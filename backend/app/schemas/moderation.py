from typing import List, Literal, Optional
from pydantic import BaseModel, Field, ConfigDict


class TextChecks(BaseModel):
    title_appropriate: Optional[bool] = None
    description_appropriate: Optional[bool] = None
    description_complete: Optional[bool] = None
    contains_inappropriate_content: Optional[bool] = None
    contains_spam: Optional[bool] = None
    suspected_fraud: Optional[bool] = None
    category_matches: Optional[bool] = None


class ImageChecks(BaseModel):
    images_relevant: Optional[bool] = None
    image_matches_description: Optional[bool] = None
    category_matches: Optional[bool] = None
    image_quality_acceptable: Optional[bool] = None
    contains_inappropriate_content: Optional[bool] = None
    contains_violence: Optional[bool] = None
    suspected_prohibited_item: Optional[bool] = None
    images_consistent: Optional[bool] = None


class GeminiModerationResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text_check: TextChecks
    image_check: ImageChecks
    suspected_prohibited_item: Optional[bool] = None
    requires_human_review: Optional[bool] = None
    violations: List[str] = Field(default_factory=list)
    reasons: List[str] = Field(default_factory=list)
    recommendations: List[str] = Field(default_factory=list)
    decision: Literal["APPROVE", "REVIEW", "NEEDS_REVISION"]


def validate_safe_decision(result: GeminiModerationResult) -> str:
    """Fail closed on missing or conflicting material checks."""
    tc, ic = result.text_check, result.image_check
    required = [tc.title_appropriate, tc.description_appropriate, tc.description_complete,
                tc.contains_inappropriate_content, tc.contains_spam, tc.suspected_fraud,
                tc.category_matches, ic.images_relevant, ic.image_matches_description,
                ic.category_matches, ic.image_quality_acceptable,
                ic.contains_inappropriate_content, ic.contains_violence,
                ic.suspected_prohibited_item, ic.images_consistent,
                result.suspected_prohibited_item, result.requires_human_review]
    if any(value is None for value in required):
        return "REVIEW"
    if (tc.suspected_fraud or tc.contains_inappropriate_content or ic.contains_inappropriate_content
        or ic.contains_violence or ic.suspected_prohibited_item or result.suspected_prohibited_item
        or result.requires_human_review):
        return "REVIEW"
    if result.decision == "APPROVE" and (
        result.requires_human_review
        or result.suspected_prohibited_item
        or bool(result.violations)
        or any(value is False for value in [tc.title_appropriate, tc.description_appropriate,
            tc.description_complete, tc.category_matches, ic.images_relevant,
            ic.image_matches_description, ic.category_matches, ic.image_quality_acceptable,
            ic.images_consistent])
        or any(value is True for value in [tc.contains_inappropriate_content, tc.contains_spam,
            tc.suspected_fraud, ic.contains_inappropriate_content, ic.contains_violence,
            ic.suspected_prohibited_item])
    ):
        return "REVIEW"
    return result.decision
