import unittest
from unittest.mock import MagicMock

from app.api.admin import _json, _mask_identity, _safe_user


class AdminApiHelperTests(unittest.TestCase):
    def test_identity_number_is_masked_to_last_four_digits(self):
        self.assertEqual(_mask_identity("079205012345"), "••••••••2345")
        self.assertIsNone(_mask_identity(None))

    def test_sensitive_fields_are_removed_recursively(self):
        result = _json({
            "username": "collector",
            "password": "hash-value",
            "wallet": {"pin_code": "123456", "available_balance": 42},
        })
        self.assertEqual(result, {"username": "collector", "wallet": {"available_balance": 42}})

    def test_admin_user_view_hides_identity_images_and_masks_number(self):
        database = MagicMock()
        database.accounts.find_one.return_value = {"username": "collector", "is_active": True}
        database.account_roles.find.return_value = []
        database.roles.find.return_value = []
        user = {
            "_id": "user-1",
            "account_id": "account-1",
            "identity_card": "079205012345",
            "identity_front_image": "https://example.test/front.jpg",
            "identity_back_image": "https://example.test/back.jpg",
        }

        with unittest.mock.patch("app.api.admin.get_mongo_db", return_value=database):
            result = _safe_user(user)

        self.assertEqual(result["identity_card"], "••••••••2345")
        self.assertEqual(result["username"], "collector")
        self.assertNotIn("identity_front_image", result)
        self.assertNotIn("identity_back_image", result)


if __name__ == "__main__":
    unittest.main()
