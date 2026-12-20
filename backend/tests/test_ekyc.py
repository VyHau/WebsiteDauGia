"""Exercise the eKYC endpoint using synthetic images. No external uploads or account writes."""
import unittest
from io import BytesIO
from unittest.mock import MagicMock, patch

import numpy as np
import zxingcpp
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from app.api import ekyc
from app.models.enums import UserVerificationStatus
from app.models.user import User
from app.services import ekyc_service as reader


def jpeg(number=None):
    if number:
        payload = f"{number}||DEMO|01012000|X|TEST|01012021"
        if hasattr(zxingcpp, "create_barcode"):
            qr = zxingcpp.create_barcode(payload, zxingcpp.BarcodeFormat.QRCode).to_image(scale=5)
        else:
            qr = zxingcpp.write_barcode(zxingcpp.BarcodeFormat.QRCode, payload, 240, 240)
        image = Image.fromarray(np.asarray(qr))
    else:
        image = Image.new("RGB", (360, 220), "white")
    buf = BytesIO()
    image.save(buf, format="JPEG", quality=96)
    return buf.getvalue()


class EkycTests(unittest.TestCase):
    def setUp(self):
        self.blank = jpeg()
        self.number = "000000000001"
        self.user = User(id="test", verification_status=UserVerificationStatus.UNVERIFIED)
        self.db = MagicMock()
        self.db.query.return_value.filter.return_value.first.return_value = None
        self.db.query.return_value.filter.return_value.with_for_update.return_value.first.return_value = self.user
        app = FastAPI()
        app.include_router(ekyc.router)
        app.dependency_overrides[ekyc.get_current_user] = lambda: self.user
        app.dependency_overrides[ekyc.get_db] = lambda: self.db
        self.client = self.enterContext(TestClient(app))
        self.upload = self.enterContext(patch.object(reader.EkycService, "upload_image", return_value="mock-url"))

    def submit(self, front, back, **fields):
        return self.client.post("/ekyc/verify", files={
            "front_image": ("front.jpg", front, "image/jpeg"),
            "back_image": ("back.jpg", back, "image/jpeg"),
        }, data=fields)

    def assertUnchanged(self):
        self.upload.assert_not_called()
        self.db.commit.assert_not_called()
        self.assertEqual(self.user.verification_status, UserVerificationStatus.UNVERIFIED)

    def test_front_qr_and_leading_zeros(self):
        with patch.object(reader, "_ocr_front_image") as ocr:
            res = self.submit(jpeg(self.number), self.blank)
        self.assertEqual(res.status_code, 200, res.text)
        self.assertTrue(res.json()["auto_detected"])
        self.assertEqual(self.user.identity_card, self.number)
        self.assertEqual(self.user.verification_status, UserVerificationStatus.VERIFIED)
        ocr.assert_not_called()
        self.assertEqual(self.upload.await_count, 2)

    def test_back_qr(self):
        res = self.submit(self.blank, jpeg(self.number))
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(self.user.identity_card, self.number)

    def test_typed_number_cannot_replace_unreadable_images(self):
        with patch.object(reader, "_ocr_front_image", return_value=None):
            res = self.submit(self.blank, self.blank, id_card_number=self.number)
        self.assertEqual(res.status_code, 400)
        self.assertNotIn("nhập", res.json()["detail"])
        self.assertUnchanged()

    def test_corrupt_side_blocks_even_with_readable_qr(self):
        for front, back, side in [(b"broken", jpeg(self.number), "mặt trước"),
                                  (jpeg(self.number), b"broken", "mặt sau")]:
            with self.subTest(side=side):
                res = self.submit(front, back)
                self.assertEqual(res.status_code, 400)
                self.assertIn(side, res.json()["detail"])
                self.assertUnchanged()

    def test_oversized_upload(self):
        with patch.object(ekyc, "MAX_IMAGE_BYTES", len(self.blank)):
            res = self.submit(self.blank, self.blank + b"x")
        self.assertEqual(res.status_code, 413)
        self.assertUnchanged()

    def test_conflicting_qr(self):
        res = self.submit(jpeg(self.number), jpeg("000000000002"))
        self.assertEqual(res.status_code, 400)
        self.assertUnchanged()

    def test_duplicate_card_rejected(self):
        self.db.query.return_value.filter.return_value.first.return_value = User(id="someone-else")
        res = self.submit(jpeg(self.number), self.blank)
        self.assertEqual(res.status_code, 400)
        self.assertUnchanged()

    def test_ocr_fallback_and_ambiguous_results(self):
        line = [[], ("No: 000 000 000 001", 0.98)]
        with patch.object(reader, "_get_ocr") as get_ocr:
            get_ocr.return_value.ocr.return_value = [[line]]
            res = self.submit(self.blank, self.blank)
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(self.user.identity_card, self.number)
        self.assertIsNone(reader._number_from_ocr([[line, [[], ("000000000002", 0.99)]]]))
        self.assertIsNone(reader._number_from_ocr([[[[], ("000000000001", 0.3)]]]))
        self.assertIsNone(reader._number_from_ocr([[[[], ("000000000001 2", 0.99)]]]))
        self.assertIsNone(reader._extract_cccd_from_qr("OTHER|000000000001"))

    def test_unavailable_ocr_is_not_a_photo_error(self):
        with self.assertLogs(reader.logger, level="ERROR") as logs, \
             patch.object(reader, "_ocr_front_image", side_effect=RuntimeError(self.number)):
            res = self.submit(self.blank, self.blank)
        self.assertEqual(res.status_code, 503)
        self.assertNotIn(self.number, "".join(logs.output) + res.text)
        self.assertUnchanged()
