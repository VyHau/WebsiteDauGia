import unittest
from io import BytesIO
from unittest.mock import patch
from PIL import Image

from app.schemas.moderation import GeminiModerationResult, validate_safe_decision


def result(**overrides):
    payload = {
        "text_check": {"title_appropriate": True, "description_appropriate": True,
                       "description_complete": True, "contains_inappropriate_content": False,
                       "contains_spam": False, "suspected_fraud": False, "category_matches": True},
        "image_check": {"images_relevant": True, "image_matches_description": True,
                        "category_matches": True, "image_quality_acceptable": True,
                        "contains_inappropriate_content": False, "contains_violence": False,
                        "suspected_prohibited_item": False, "images_consistent": True},
        "suspected_prohibited_item": False, "requires_human_review": False,
        "violations": [], "reasons": ["Nội dung phù hợp"], "recommendations": [], "decision": "APPROVE",
    }
    payload.update(overrides)
    return GeminiModerationResult.model_validate(payload)


class ModerationDecisionTests(unittest.TestCase):
    def test_complete_clear_result_can_be_approved(self):
        self.assertEqual(validate_safe_decision(result()), "APPROVE")

    def test_unknown_important_check_fails_closed(self):
        payload = result().model_dump()
        payload["image_check"]["images_consistent"] = None
        self.assertEqual(validate_safe_decision(GeminiModerationResult.model_validate(payload)), "REVIEW")

    def test_conflicting_approve_is_review(self):
        payload = result().model_dump()
        payload["text_check"]["suspected_fraud"] = True
        self.assertEqual(validate_safe_decision(GeminiModerationResult.model_validate(payload)), "REVIEW")

    def test_revision_decision_is_preserved(self):
        self.assertEqual(validate_safe_decision(result(decision="NEEDS_REVISION")), "NEEDS_REVISION")

    def test_schema_rejects_unrecognized_decision(self):
        with self.assertRaises(Exception):
            result(decision="AUTO_APPROVE")

    def test_explicit_review_and_revision_are_supported(self):
        self.assertEqual(validate_safe_decision(result(decision="REVIEW")), "REVIEW")
        self.assertEqual(validate_safe_decision(result(decision="NEEDS_REVISION")), "NEEDS_REVISION")

    def test_prohibited_or_suspected_fraud_never_passes(self):
        payload = result().model_dump()
        payload["suspected_prohibited_item"] = True
        self.assertEqual(validate_safe_decision(GeminiModerationResult.model_validate(payload)), "REVIEW")

    def test_violations_prevent_auto_approve(self):
        self.assertEqual(validate_safe_decision(result(violations=["Ảnh mờ"])), "REVIEW")


class GeminiProviderMockTests(unittest.TestCase):
    @staticmethod
    def image_bytes():
        image = Image.new("RGB", (8, 8), "white")
        output = BytesIO()
        image.save(output, format="PNG")
        return output.getvalue()

    def test_multimodal_request_uses_schema_and_returns_validated_result(self):
        from app.services.moderation import gemini_service

        class Models:
            def generate_content(self, **kwargs):
                self.kwargs = kwargs
                return type("Response", (), {"text": result().model_dump_json()})()

        models = Models()
        with patch.object(gemini_service.settings, "GEMINI_API_KEY", "unit-test-key"), \
             patch.object(gemini_service.genai, "Client", return_value=type("Client", (), {"models": models})()):
            parsed = gemini_service.moderate_item("Vật phẩm", "Mô tả", "Tranh", [self.image_bytes()])
        self.assertEqual(parsed.decision, "APPROVE")
        self.assertEqual(models.kwargs["model"], gemini_service.settings.GEMINI_MODEL)
        self.assertIsNotNone(models.kwargs["config"].response_schema)
        self.assertNotIn("additionalProperties", str(models.kwargs["config"].response_schema))
        self.assertEqual(len(models.kwargs["contents"]), 2)

    def test_image_normalization_discards_original_format_and_metadata(self):
        from app.services.moderation.gemini_service import normalize_image
        normalized, mime = normalize_image(self.image_bytes())
        self.assertEqual(mime, "image/jpeg")
        self.assertEqual(Image.open(BytesIO(normalized)).format, "JPEG")

    def test_english_moderation_text_is_translated_to_vietnamese(self):
        from app.services.moderation import gemini_service

        en_payload = result(
            decision="NEEDS_REVISION",
            violations=["IMAGE_DESCRIPTION_MISMATCH"],
            reasons=["The image shows a watch instead of a vase."],
            recommendations=["Please upload photos of the vase."],
        ).model_dump_json()
        vi_payload = (
            '{"violations": ["Hình ảnh chưa khớp với mô tả vật phẩm"], '
            '"reasons": ["Hình ảnh hiển thị đồng hồ thay vì bình gốm."], '
            '"recommendations": ["Vui lòng tải lên hình ảnh của bình gốm."]}'
        )

        class Models:
            def __init__(self):
                self.calls = 0

            def generate_content(self, **kwargs):
                self.calls += 1
                text = en_payload if self.calls == 1 else vi_payload
                return type("Response", (), {"text": text})()

        models = Models()
        with patch.object(gemini_service.settings, "GEMINI_API_KEY", "unit-test-key"), \
             patch.object(gemini_service.genai, "Client", return_value=type("Client", (), {"models": models})()):
            parsed = gemini_service.moderate_item("Bình gốm", "Mô tả bình gốm", "Đồ cổ", [self.image_bytes()])
        self.assertEqual(models.calls, 2)
        self.assertEqual(parsed.violations, ["Hình ảnh chưa khớp với mô tả vật phẩm"])
        self.assertEqual(parsed.reasons, ["Hình ảnh hiển thị đồng hồ thay vì bình gốm."])
        self.assertEqual(parsed.recommendations, ["Vui lòng tải lên hình ảnh của bình gốm."])

    def test_falls_back_to_next_model_when_primary_returns_503(self):
        from app.services.moderation import gemini_service

        class Models:
            def __init__(self):
                self.models_tried = []

            def generate_content(self, **kwargs):
                self.models_tried.append(kwargs["model"])
                if len(self.models_tried) == 1:
                    raise RuntimeError("503 UNAVAILABLE. high demand")
                return type("Response", (), {"text": result().model_dump_json()})()

        models = Models()
        with patch.object(gemini_service.settings, "GEMINI_API_KEY", "unit-test-key"), \
             patch.object(gemini_service.settings, "GEMINI_MODEL", "gemini-3.5-flash-lite"), \
             patch.object(gemini_service.genai, "Client", return_value=type("Client", (), {"models": models})()):
            parsed = gemini_service.moderate_item("Bình gốm", "Mô tả", "Đồ cổ", [self.image_bytes()])
        self.assertEqual(parsed.decision, "APPROVE")
        self.assertEqual(models.models_tried, ["gemini-3.5-flash-lite", "gemini-3.5-flash"])


if __name__ == "__main__":
    unittest.main()
