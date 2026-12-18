"""Run with TEST_MONGODB_URL set. Each test uses its own temporary database."""

import os
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pymongo import MongoClient

from app.api import admin, orders
from app.core import database
from app.core.security import create_access_token, get_password_hash


@unittest.skipUnless(os.getenv("TEST_MONGODB_URL"), "Set TEST_MONGODB_URL for MongoDB integration tests")
class OrderDisputeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = MongoClient(os.environ["TEST_MONGODB_URL"], serverSelectionTimeoutMS=5000)
        cls.addClassCleanup(cls.client.close)
        cls.app = FastAPI()
        cls.app.include_router(orders.router)
        cls.app.include_router(admin.router)
        cls.pin = get_password_hash("123456")

    def setUp(self):
        self.db = self.client[f"test_orders_{uuid.uuid4().hex}"]
        self.addCleanup(self.client.drop_database, self.db.name)
        self.enterContext(patch.object(database, "mongo_db", self.db))
        self.api = self.enterContext(TestClient(self.app))
        for user in ["buyer", "seller", "admin", "admin2"]:
            self.db.users.insert_one({"_id": user, "account_id": user, "reputation_score": 90})
            self.db.accounts.insert_one({"_id": user, "username": user, "is_active": True})
        self.db.roles.insert_one({"_id": "role", "name": "ADMIN"})
        for user in ["admin", "admin2"]:
            self.db.account_roles.insert_one({"account_id": user, "role_id": "role"})
        self.db.wallets.insert_many([
            {"_id": "buyer", "user_id": "buyer", "wallet_type": "USER_WALLET",
             "available_balance": 1800000, "frozen_balance": 200000, "pin_code": self.pin},
            {"_id": "seller", "user_id": "seller", "wallet_type": "USER_WALLET", "available_balance": 50000},
            {"_id": "escrow", "wallet_type": "ESCROW_WALLET", "available_balance": 3000000},
            {"_id": "fees", "wallet_type": "ADMIN_WALLET", "available_balance": 5000},
        ])
        self.db.products.insert_one({"_id": "product", "name": "Đồng hồ"})
        self.db.auctions.insert_one({"_id": "sale", "product_id": "product", "user_id": "seller",
                                     "current_price": 1000000, "deposit_amount": 200000, "platform_fee": 7.5})
        self.db.auction_records.insert_one({"_id": "invoice", "auction_id": "sale", "user_id": "buyer",
                                            "status": "PENDING", "winning_rank": 1})
        self.post("/invoices/invoice/checkout", json={"dia_chi_giao_hang": "HCM", "pin_code": "123456"})
        self.order = self.db.orders.find_one()["_id"]
        self.url = f"/orders/{self.order}"
        self.post(self.url + "/shipping", "seller", json={"carrier_name": "Test", "tracking_number": "ABC",
                                                          "estimated_delivery": "2027-01-01"})
        self.assertBalances(1000000, 50000, 4000000, 5000)

    @staticmethod
    def headers(user):
        return {"Authorization": "Bearer " + create_access_token({"user_id": user})}

    def post(self, path, user="buyer", expected=200, **kwargs):
        response = self.api.post(path, headers=self.headers(user), **kwargs)
        self.assertEqual(response.status_code, expected, response.text)
        return response.json()

    def assertBalances(self, buyer, seller, escrow, fees):
        wallets = {w["_id"]: w for w in self.db.wallets.find()}
        self.assertEqual(wallets["buyer"]["frozen_balance"], 0)
        self.assertEqual({k: v["available_balance"] for k, v in wallets.items()},
                         dict(buyer=buyer, seller=seller, escrow=escrow, fees=fees))

    def dispute(self, **kwargs):
        result = self.post(self.url + "/dispute", data={"reason": "Hỏng", "description": "Vỡ mặt kính"}, **kwargs)
        self.assertEqual(self.db.orders.find_one()["status"], "DISPUTED")
        self.assertBalances(1000000, 50000, 4000000, 5000)
        self.assertEqual(self.db.notifications.count_documents({"notification_type": "admin_dispute_alert"}), 2)
        return f"/admin/disputes/{result['dispute_id']}/resolve"

    def assertPaid(self):
        self.assertEqual(self.db.orders.find_one()["status"], "COMPLETED")
        self.assertBalances(1000000, 975000, 3000000, 80000)
        rows = list(self.db.wallet_transactions.find({"reference_id": self.order}))
        self.assertCountEqual([(r["transaction_type"], r["amount"], r["status"]) for r in rows],
                              [("FEE", 75000, "SUCCESS"), ("TRANSFER", 925000, "SUCCESS")])

    def test_confirm_then_review_never_pays_twice(self):
        self.post(self.url + "/confirm-receipt", "seller", 403)
        self.post(self.url + "/confirm-receipt")
        self.assertPaid()
        self.post(self.url + "/confirm-receipt", expected=409)
        self.post(self.url + "/dispute", expected=409, data={"reason": "x", "description": "y"})
        self.db.wallet_transactions.update_many({}, {"$unset": {"status": ""}})
        review = {"rating": 5, "comment": "Tốt"}
        self.post(self.url + "/complete", json=review)
        self.post(self.url + "/complete", expected=409, json=review)
        self.assertBalances(1000000, 975000, 3000000, 80000)
        self.assertEqual(self.db.reputation_histories.count_documents({}), 1)

    def test_reject_requires_reason_and_pays_once(self):
        url = self.dispute()
        self.post(self.url + "/confirm-receipt", expected=409)
        self.post(self.url + "/complete", expected=409, json={"rating": 5, "comment": ""})
        self.post(self.url + "/dispute", expected=409, data={"reason": "x", "description": "y"})
        self.post(url, "buyer", 403, json={"decision": "REJECTED", "resolution": "invalid"})
        self.post(url, "admin", 422, json={"decision": "REJECTED", "resolution": "   a "})
        self.assertBalances(1000000, 50000, 4000000, 5000)
        reason = "Ảnh không khớp với đơn"
        self.post(url, "admin", json={"decision": "REJECTED", "resolution": f"  {reason} "})
        self.post(url, "admin2", 409, json={"decision": "RESOLVED", "resolution": "Thử lại"})
        self.assertPaid()
        self.assertEqual(self.db.users.find_one({"_id": "buyer"})["reputation_score"], 90)
        self.assertEqual(self.db.reputation_histories.count_documents({"user_id": "buyer"}), 0)
        self.assertEqual(self.db.disputes.find_one()["resolved_by"], "admin")
        self.assertEqual(self.db.admin_audit_logs.find_one()["reason"], reason)
        for user, page in [("buyer", "purchases"), ("seller", "sales")]:
            row = self.api.get("/orders/me/" + page, headers=self.headers(user)).json()[0]
            self.assertEqual((row["dispute_status"], row["resolution_reason"]), ("REJECTED", reason))
        for notification in self.db.notifications.find({"notification_type": "court_decision"}):
            self.assertIn(reason, notification["content"])

    def test_accept_refunds_full_price_including_deposit_without_fee(self):
        with patch.object(orders.EkycService, "upload_image", return_value="https://example.test/image.jpg"):
            url = self.dispute(files={"evidence_images": ("photo.jpg", b"photo", "image/jpeg")})
        listing = self.api.get("/admin/resources/disputes?status=PENDING", headers=self.headers("admin"))
        self.assertEqual(listing.json()["items"][0]["evidence_urls"], ["https://example.test/image.jpg"])
        self.post(url, "admin", json={"decision": "RESOLVED", "resolution": "Hàng vỡ"})
        self.post(url, "admin2", 409, json={"decision": "REJECTED", "resolution": "Thử lại"})
        self.post(self.url + "/complete", expected=409, json={"rating": 5, "comment": ""})
        self.assertEqual(self.db.orders.find_one()["status"], "REFUNDED")
        self.assertEqual(self.db.disputes.find_one()["status"], "RESOLVED")
        self.assertEqual(self.db.users.find_one({"_id": "seller"})["reputation_score"], 60)
        self.assertEqual(self.db.reputation_histories.count_documents({"user_id": "seller", "score_change": -30}), 1)
        self.assertBalances(2000000, 50000, 3000000, 5000)
        rows = list(self.db.wallet_transactions.find({"reference_id": self.order}))
        self.assertEqual([(r["transaction_type"], r["amount"], r["status"]) for r in rows],
                         [("REFUND", 1000000, "SUCCESS")])

    def test_missing_payment_cannot_use_other_orders_escrow(self):
        url = self.dispute()
        self.db.wallet_transactions.update_one({"transaction_type": "PAYMENT"}, {"$set": {"status": "FAILED"}})
        self.post(url, "admin", 409, json={"decision": "RESOLVED", "resolution": "Hàng vỡ"})
        self.assertBalances(1000000, 50000, 4000000, 5000)
        self.assertEqual(self.db.disputes.find_one()["status"], "PENDING")
        self.assertNotIn("processing_token", self.db.orders.find_one())
        self.assertEqual(self.db.admin_audit_logs.count_documents({}), 0)

    def test_simultaneous_opposite_decisions(self):
        url = self.dispute()

        def decide(decision):
            with TestClient(self.app) as api:
                return api.post(url, headers=self.headers("admin"), json={"decision": decision, "resolution": "Test"})

        with ThreadPoolExecutor(2) as pool:
            responses = list(pool.map(decide, ["RESOLVED", "REJECTED"]))
        self.assertCountEqual([r.status_code for r in responses], [200, 409])
        self.assertEqual(self.db.admin_audit_logs.count_documents({}), 1)
        if self.db.disputes.find_one()["status"] == "RESOLVED":
            self.assertBalances(2000000, 50000, 3000000, 5000)
        else:
            self.assertPaid()

    def test_confirmation_during_image_upload(self):
        async def confirm_first(*args):
            import httpx
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://test") as api:
                response = await api.post(self.url + "/confirm-receipt", headers=self.headers("buyer"))
                self.assertEqual(response.status_code, 200)
            return "https://example.test/photo.jpg"

        with patch.object(orders.EkycService, "upload_image", side_effect=confirm_first):
            self.post(self.url + "/dispute", expected=409, data={"reason": "x", "description": "y"},
                      files={"evidence_images": ("photo.jpg", b"photo", "image/jpeg")})
        self.assertPaid()
        self.assertEqual(self.db.disputes.count_documents({}), 0)

    def test_legacy_received_pays_only_if_no_transfer_exists(self):
        self.db.orders.update_one({}, {"$set": {"status": "RECEIVED"}})
        self.db.wallet_transactions.update_one({"transaction_type": "PAYMENT"}, {
            "$set": {"reference_id": "pay_escrow_sale"}, "$unset": {"status": ""},
        })
        self.post(self.url + "/complete", json={"rating": 4, "comment": ""})
        self.assertPaid()

    def test_insufficient_escrow_permits_retry_only_after_funding(self):
        url = self.dispute()
        self.db.wallets.update_one({"_id": "escrow"}, {"$set": {"available_balance": 999999}})
        payload = {"decision": "RESOLVED", "resolution": "Thiếu hàng"}
        self.post(url, "admin", 409, json=payload)
        self.assertBalances(1000000, 50000, 999999, 5000)
        self.assertEqual(self.db.orders.find_one()["status"], "DISPUTED")
        self.assertEqual(self.db.reputation_histories.count_documents({}), 0)
        self.db.wallets.update_one({"_id": "escrow"}, {"$set": {"available_balance": 1000000}})
        self.post(url, "admin", json=payload)
        self.assertBalances(2000000, 50000, 0, 5000)

    def test_legacy_transfer_prevents_double_settlement(self):
        url = self.dispute()
        self.db.wallet_transactions.insert_one({"transaction_type": "TRANSFER", "reference_id": self.order})
        for decision in ("RESOLVED", "REJECTED"):
            self.post(url, "admin", 409, json={"decision": decision, "resolution": "Thử lại"})
        self.assertBalances(1000000, 50000, 4000000, 5000)

    def test_unauthorized_or_blank_dispute_and_patch_without_reason(self):
        path = self.url + "/dispute"
        self.post(path, "seller", 403, data={"reason": "Hỏng", "description": "Vỡ mặt kính"})
        self.post(path, expected=422, data={"reason": "  ", "description": "Vỡ mặt kính"})
        url = self.dispute()
        response = self.api.patch(url, headers=self.headers("admin"), json={"decision": "REJECTED"})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(self.db.disputes.find_one()["status"], "PENDING")
        self.assertBalances(1000000, 50000, 4000000, 5000)

    def test_zero_fee_and_repeated_checkout(self):
        self.post("/invoices/sale/checkout", expected=400, json={"dia_chi_giao_hang": "HCM", "pin_code": "123456"})
        self.assertEqual(self.db.wallet_transactions.count_documents({"transaction_type": "PAYMENT"}), 1)
        self.db.auctions.update_one({}, {"$set": {"platform_fee": 0}})
        self.post(self.url + "/confirm-receipt")
        self.assertBalances(1000000, 1050000, 3000000, 5000)
        self.assertEqual(self.db.wallet_transactions.count_documents({"transaction_type": "FEE"}), 0)
