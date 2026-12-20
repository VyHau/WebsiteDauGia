"""Integration tests using real MongoDB collections in a disposable database per test."""
import os
import unittest
from datetime import datetime, timedelta, timezone
from io import BytesIO
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from pymongo import MongoClient

from app.api import auctions, auth, orders
from app.core import database
from app.core.security import create_access_token, get_password_hash
from app.services.auction_closer import process_ended_auctions, process_expired_invoices, process_pending_auctions
from app.services.notification_service import send_notification


@unittest.skipUnless(os.getenv("TEST_MONGODB_URL"), "Set TEST_MONGODB_URL for MongoDB integration tests")
class AuctionLifecycleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = MongoClient(os.environ["TEST_MONGODB_URL"], serverSelectionTimeoutMS=5000)
        cls.addClassCleanup(cls.client.close)
        cls.app = FastAPI()
        for module in (auth, auctions, orders):
            cls.app.include_router(module.router)
        cls.pin = get_password_hash("123456")

    def setUp(self):
        self.db = self.client[f"test_auction_{uuid4().hex}"]
        self.addCleanup(self.client.drop_database, self.db.name)
        self.enterContext(patch.object(database, "mongo_db", self.db))
        self.api = self.enterContext(TestClient(self.app))
        for uid in ("seller", "buyer", "other"):
            self.db.accounts.insert_one({"_id": uid, "username": uid, "password": self.pin, "is_active": True})
            self.db.users.insert_one({"_id": uid, "account_id": uid, "full_name": uid,
                                      "verification_status": "VERIFIED", "reputation_score": 90})
            self.db.wallets.insert_one({"_id": uid, "user_id": uid, "wallet_type": "USER_WALLET",
                                        "available_balance": 2000000, "frozen_balance": 0, "pin_code": self.pin})
        self.db.wallets.insert_many([
            {"_id": "fees", "wallet_type": "ADMIN_WALLET", "available_balance": 0},
            {"_id": "escrow", "wallet_type": "ESCROW_WALLET", "available_balance": 0},
        ])
        self.db.categories.insert_one({"_id": "cat", "name": "Đồng hồ"})
        self.db.products.insert_one({"_id": "item", "name": "Đồng hồ", "category_id": "cat"})
        self.db.auctions.insert_one({
            "_id": "sale", "user_id": "seller", "product_id": "item", "status": "ACTIVE",
            "start_time": datetime.now() - timedelta(hours=1), "end_time": datetime.now() + timedelta(hours=1),
            "start_price": 1000000, "current_price": 1000000, "step_price": 50000,
            "deposit_amount": 200000, "platform_fee": 5, "cancellation_fee": 10,
        })

    def request(self, method, path, uid="buyer", expected=200, **kwargs):
        token = create_access_token({"user_id": uid})
        response = self.api.request(method, path, headers={"Authorization": f"Bearer {token}"}, **kwargs)
        self.assertEqual(response.status_code, expected, response.text)
        return response.json()

    def bid(self, uid="buyer", amount=1050000):
        self.request("POST", "/auctions/sale/bid", uid, json={"bid_amount": amount})

    def assertWallet(self, uid, available, frozen=0):
        wallet = self.db.wallets.find_one({"_id": uid})
        self.assertEqual((wallet["available_balance"], wallet.get("frozen_balance", 0)), (available, frozen))

    def test_cancel_no_bidders_requires_fee_wallet(self):
        fees = self.db.wallets.find_one_and_delete({"_id": "fees"})
        self.request("POST", "/auctions/sale/cancel", "seller", 409)
        self.assertWallet("seller", 2000000)
        self.assertEqual(self.db.wallet_transactions.count_documents({}), 0)
        self.db.wallets.insert_one(fees)
        self.request("POST", "/auctions/sale/cancel", "seller")
        self.assertWallet("seller", 1900000)
        self.assertWallet("fees", 100000)
        self.assertEqual(self.db.auctions.find_one()["status"], "CANCELLED")

    def test_cancel_returns_deposits_and_pays_each_bidder_once(self):
        self.bid()
        self.bid("other", 1100000)
        self.bid("buyer", 1150000)
        self.assertWallet("buyer", 1800000, 200000)
        self.request("POST", "/auctions/sale/cancel", "seller")
        self.request("POST", "/auctions/sale/cancel", "seller", 400)
        self.assertWallet("seller", 1900000)
        self.assertWallet("fees", 5000)
        for uid in ("buyer", "other"):
            self.assertWallet(uid, 2047500)
        self.assertEqual(self.db.wallet_transactions.count_documents({"transaction_type": "TRANSFER"}), 2)

    def test_cancel_never_uses_another_auctions_deposit(self):
        self.bid()
        self.db.wallet_transactions.update_one({}, {"$set": {"reference_id": "another"}})
        self.request("POST", "/auctions/sale/cancel", "seller", 409)
        self.assertWallet("buyer", 1800000, 200000)
        self.assertWallet("seller", 2000000)
        self.assertWallet("fees", 0)

    def close_sale(self):
        self.db.auctions.update_one({}, {"$set": {"end_time": datetime.now() - timedelta(minutes=1)}})
        process_ended_auctions()

    def overdue(self):
        self.bid("other")
        self.bid("buyer", 1100000)
        self.close_sale()
        record = self.db.auction_records.find_one()
        self.assertEqual((record["status"], record["winning_price"]), ("PENDING", 1100000))
        self.db.auction_records.update_one({}, {"$set": {"expiry_time": datetime.now() - timedelta(hours=1)}})
        return "/invoices/" + record["_id"]

    def checkout(self, path, uid, expected=200):
        self.request("POST", path + "/checkout", uid, expected,
                     json={"dia_chi_giao_hang": "HCM", "pin_code": "123456"})

    def test_block_late_checkout_then_promote_at_own_bid(self):
        path = self.overdue()
        self.checkout(path, "buyer", 409)
        self.assertWallet("escrow", 0)
        self.assertEqual(self.request("GET", path)["status"], "EXPIRED")
        process_expired_invoices()
        process_expired_invoices()
        self.assertEqual(self.db.auction_records.count_documents({}), 2)
        self.assertEqual(self.request("GET", path)["status"], "FAILED")
        self.assertEqual(self.db.reputation_histories.count_documents({"user_id": "buyer"}), 1)
        self.assertWallet("seller", 2200000)
        self.assertWallet("buyer", 1800000)
        second = self.db.auction_records.find_one({"winning_rank": 2})
        self.assertEqual((second["user_id"], second["status"], second["winning_price"]), ("other", "PENDING", 1050000))
        path = "/invoices/" + second["_id"]
        self.assertEqual(self.request("GET", path, "other")["winning_price"], 1050000)
        self.assertEqual(self.request("GET", "/orders/me/purchases", "other")[0]["total_amount"], 1050000)
        self.checkout(path, "other")
        self.assertEqual(self.db.orders.find_one()["total_amount"], 1050000)
        self.assertWallet("other", 950000)
        self.assertWallet("escrow", 1050000)

    def test_missing_frozen_funds_never_create_money_or_promote(self):
        self.overdue()
        self.db.wallets.update_one({"_id": "buyer"}, {"$set": {"frozen_balance": 0}})
        with self.assertLogs("app.services.auction_closer", level="ERROR"):
            process_expired_invoices()
        self.assertWallet("seller", 2000000)
        self.assertEqual(self.db.auction_records.count_documents({}), 1)
        self.assertEqual(self.db.reputation_histories.count_documents({}), 0)
        self.assertNotIn("processing_token", self.db.auction_records.find_one())

    def test_legacy_missing_status_cannot_pay_late_or_be_auto_penalized(self):
        path = self.overdue()
        self.db.auction_records.update_one({}, {"$unset": {"status": ""}})
        self.checkout(path, "buyer", 409)
        process_expired_invoices()
        self.assertEqual(self.request("GET", path)["status"], "EXPIRED")
        self.assertNotIn("status", self.db.auction_records.find_one())
        self.assertWallet("buyer", 1800000, 200000)
        self.assertWallet("seller", 2000000)
        self.assertEqual(self.db.reputation_histories.count_documents({}), 0)

    def test_late_approval_waits_for_seller_to_reschedule(self):
        self.db.auctions.update_one({}, {"$set": {"status": "PENDING", "moderation_status": "APPROVED",
                                                   "moderated_at": datetime.now(timezone.utc)}})
        process_pending_auctions()
        process_pending_auctions()
        self.assertTrue(self.db.auctions.find_one()["moderation_schedule_confirmation"])
        self.assertEqual(self.request("GET", "/auctions?status=PENDING"), [])
        self.assertEqual(self.db.notifications.count_documents({}), 1)
        data = {"start_time": (datetime.now() + timedelta(hours=1)).isoformat(),
                "end_time": (datetime.now() + timedelta(hours=2)).isoformat()}
        self.request("POST", "/auctions/my/sale/confirm-schedule", "seller", data=data)
        self.db.auctions.update_one({}, {"$set": {"start_time": datetime.now() - timedelta(minutes=1),
                                                   "moderated_at": datetime.now(timezone.utc) - timedelta(minutes=2)}})
        process_pending_auctions()
        self.assertEqual(self.db.auctions.find_one()["status"], "ACTIVE")

    def test_catalog_tracks_opening_and_closing_with_category_filter(self):
        self.db.auctions.update_one({}, {"$set": {"status": "PENDING", "moderation_status": "APPROVED"}})

        def visible(status):
            rows = self.request("GET", f"/auctions?status={status}&category_id=cat")
            for row in rows:
                for key in ("start_time", "end_time"):
                    self.assertIsNotNone(datetime.fromisoformat(row[key]).tzinfo)
            return [row["id"] for row in rows]

        self.assertEqual(visible("PENDING"), ["sale"])
        self.assertEqual(visible("ACTIVE"), [])
        with self.api.websocket_connect("/auctions/ws") as catalog, \
             self.api.websocket_connect("/auctions/ws/sale") as detail:
            process_pending_auctions()
            self.assertEqual(catalog.receive_json(), {"type": "catalog_changed"})
            self.assertEqual(detail.receive_json(), {"type": "auction_started"})
            self.assertEqual(visible("PENDING"), [])
            self.assertEqual(visible("ACTIVE"), ["sale"])
            self.assertEqual(self.request("GET", "/auctions?status=ACTIVE&category_id=other"), [])
            self.close_sale()
            self.assertEqual(catalog.receive_json(), {"type": "catalog_changed"})
            self.assertEqual(detail.receive_json()["type"], "auction_ended")
            self.assertEqual(visible("ACTIVE"), [])
            self.assertEqual(visible("CLOSED"), ["sale"])

    def test_relist_uses_owners_image_for_moderation(self):
        self.close_sale()
        self.db.images.insert_one({"_id": "cover", "product_id": "item", "file_url": "/uploads/p.jpg", "is_cover": True})
        detail = self.request("GET", "/auctions/sale")
        self.assertEqual((detail["status"], detail["category_id"]), ("FAILED", "cat"))
        data = dict(name="Đồng hồ", category_id="cat", relist_id="sale", start_price=1000000,
                    step_price=50000, deposit_amount=200000, start_time=datetime.now().isoformat(),
                    end_time=(datetime.now() + timedelta(days=1)).isoformat())
        self.request("POST", "/auctions/create-auction", "buyer", 409, data=data)
        image = BytesIO()
        Image.new("RGB", (100, 100)).save(image, "JPEG")
        with patch.object(auctions, "_load_existing_image_bytes", return_value=image.getvalue()), \
             patch.object(auctions, "queue_moderation") as queue:
            result = self.request("POST", "/auctions/create-auction", "seller", data=data)
        queue.assert_called_once()
        self.assertTrue(queue.call_args.args[2][0])
        new_image = self.db.images.find_one({"product_id": result["product_id"]})
        self.assertEqual(new_image["file_url"], "/uploads/p.jpg")
        self.assertTrue(new_image["is_cover"])

        with patch.object(auctions, "_load_existing_image_bytes", return_value=image.getvalue()), \
             patch.object(auctions.EkycService, "upload_image", return_value="/uploads/detail.jpg"), \
             patch.object(auctions, "queue_moderation") as queue:
            result = self.request("POST", "/auctions/create-auction", "seller",
                                  data={**data, "reuse_cover": "true"},
                                  files={"files": ("detail.jpg", image.getvalue(), "image/jpeg")})
        self.assertEqual(len(queue.call_args.args[2]), 2)
        images = self.db.images.find({"product_id": result["product_id"]}).sort("is_cover", -1)
        self.assertEqual([(i["file_url"], i["is_cover"]) for i in images],
                         [("/uploads/p.jpg", True), ("/uploads/detail.jpg", False)])

    def test_notifications_websocket_order_and_persistent_read(self):
        db = database.SessionLocal()
        with self.api.websocket_connect("/auth/me/notifications/ws") as ws:
            ws.send_text(create_access_token({"user_id": "buyer"}))
            self.assertEqual(ws.receive_json()["type"], "ready")
            self.assertTrue(send_notification(db, "buyer", "0", "test"))
            self.assertEqual(ws.receive_json(), {"type": "notifications_changed"})
        for i in range(1, 22):
            self.assertTrue(send_notification(db, "buyer", str(i), "test"))
        rows = self.request("GET", "/auth/me/notifications")
        self.assertEqual([r["title"] for r in rows], [str(i) for i in range(21, 1, -1)])
        read = "/auth/notifications/" + rows[0]["id"] + "/read"
        self.request("POST", read, "other", 404)
        self.request("POST", read)
        self.assertTrue(self.db.user_notifications.find_one({"notification_id": rows[0]["id"]})["is_read"])
        self.assertEqual(self.request("GET", "/auth/me/notifications")[0]["title"], "20")

    def test_locked_login_does_not_issue_a_token(self):
        self.db.accounts.update_one({"_id": "buyer"}, {"$set": {"is_active": False}})
        response = self.api.post("/auth/login", data={"username": "buyer", "password": "123456"})
        self.assertEqual(response.status_code, 403)
        self.assertNotIn("access_token", response.json())
