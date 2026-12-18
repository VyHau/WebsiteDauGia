"""
eKYC Service — sử dụng PaddleOCR (mặt trước) + ZXing-CPP (QR mặt sau)
thay thế FPT.AI đã hết hạn sử dụng.

Chiến lược bóc tách CCCD:
1. Thử đọc QR code bằng ZXing trên CẢ HAI ảnh (nhanh, chính xác hơn)
2. Fallback OCR mặt trước bằng PaddleOCR → regex tìm 9–12 chữ số liên tiếp
"""

import re
import io
import httpx
import logging
from typing import Optional, Tuple

from fastapi import HTTPException
from app.core.config import settings

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Lazy singleton cho PaddleOCR (tránh khởi tạo khi import, nặng ~500ms)
# ---------------------------------------------------------------------------
_ocr_instance = None

def _get_ocr():
    global _ocr_instance
    if _ocr_instance is None:
        try:
            from paddleocr import PaddleOCR
            _ocr_instance = PaddleOCR(use_angle_cls=False, lang="en", show_log=False)
            logger.info("[eKYC] PaddleOCR initialized successfully")
        except Exception as e:
            logger.error(f"[eKYC] Failed to initialize PaddleOCR: {e}")
            raise
    return _ocr_instance


# ---------------------------------------------------------------------------
# Utility: đọc QR/barcode bằng ZXing-CPP
# ---------------------------------------------------------------------------
def _scan_qr_zxing(img_bytes: bytes) -> Optional[str]:
    """
    Đọc QR code / barcode từ ảnh bằng thư viện zxing-cpp.
    Trả về chuỗi nội dung QR, hoặc None nếu không tìm thấy.

    QR mặt sau CCCD Việt Nam có dạng:
        079205012345|NGUYEN VAN A|...
    → Trường đầu tiên (trước |) chính là số CCCD.
    """
    try:
        import zxingcpp
        from PIL import Image, ImageOps

        img = Image.open(io.BytesIO(img_bytes))
        img = ImageOps.exif_transpose(img).convert("RGB")
        results = zxingcpp.read_barcodes(img)
        for r in results:
            text = (r.text or "").strip()
            if text:
                logger.info(f"[eKYC] ZXing found barcode: {text[:80]}")
                return text
    except ImportError:
        logger.warning("[eKYC] zxingcpp not available, skipping QR scan")
    except Exception as e:
        logger.warning(f"[eKYC] ZXing scan error: {e}")
    return None


def _extract_cccd_from_qr(qr_text: str) -> Optional[str]:
    """
    Phân tích nội dung QR CCCD Việt Nam.
    Hỗ trợ:
    - Định dạng pipe-separated: 079205012345|...
    - Trường hợp QR chỉ chứa số CCCD thuần
    """
    if not qr_text:
        return None

    # Thử tách pipe-separated
    parts = qr_text.split("|")
    first = parts[0].strip()
    if re.match(r"^\d{9}$|^\d{12}$", first):
        return first

    # Fallback: tìm chuỗi 12 hoặc 9 chữ số trong toàn bộ QR text
    m = re.search(r"\b(\d{12}|\d{9})\b", qr_text)
    if m:
        return m.group(1)

    return None


# ---------------------------------------------------------------------------
# Utility: OCR mặt trước bằng PaddleOCR
# ---------------------------------------------------------------------------
def _ocr_front_image(img_bytes: bytes) -> Optional[str]:
    """
    Dùng PaddleOCR để nhận dạng văn bản trên mặt trước CCCD.
    Trả về số CCCD (9 hoặc 12 chữ số) nếu tìm thấy.
    """
    try:
        import numpy as np
        from PIL import Image, ImageOps

        img = Image.open(io.BytesIO(img_bytes))
        img = ImageOps.exif_transpose(img).convert("RGB")
        # Giới hạn kích thước để tránh OOM
        img.thumbnail((1800, 1800), Image.LANCZOS)

        ocr = _get_ocr()
        results = ocr.ocr(np.array(img), cls=False)

        # Ghép tất cả text nhận dạng được
        all_text = ""
        for line in (results or []):
            for item in (line or []):
                if item and len(item) >= 2:
                    all_text += " " + str(item[1][0])

        logger.info(f"[eKYC] PaddleOCR full text (truncated): {all_text[:200]}")

        # Tìm số CCCD — ưu tiên 12 chữ số trước, sau đó 9 chữ số
        m12 = re.search(r"\b\d{12}\b", all_text)
        if m12:
            return m12.group()
        m9 = re.search(r"\b\d{9}\b", all_text)
        if m9:
            return m9.group()

    except Exception as e:
        logger.error(f"[eKYC] PaddleOCR error: {e}")
    return None


# ---------------------------------------------------------------------------
# Service chính
# ---------------------------------------------------------------------------
class EkycService:
    @staticmethod
    async def extract_id_card(
        front_bytes: bytes,
        back_bytes: Optional[bytes] = None
    ) -> Tuple[Optional[str], Optional[str]]:
        """
        Bóc tách số CCCD từ ảnh CCCD.

        Chiến lược (theo thứ tự độ ưu tiên):
        1. ZXing QR scan ảnh mặt sau (nếu có) → chính xác nhất
        2. ZXing QR scan ảnh mặt trước (đôi khi có QR)
        3. PaddleOCR trên mặt trước → regex số

        Trả về: (id_card_number, error_message)
        - Nếu thành công: (số_cccd, None)
        - Nếu thất bại:   (None, thông_báo_lỗi)
        """

        # --- Bước 1: ZXing trên mặt sau ---
        if back_bytes:
            qr_text = _scan_qr_zxing(back_bytes)
            if qr_text:
                cccd = _extract_cccd_from_qr(qr_text)
                if cccd:
                    logger.info(f"[eKYC] Extracted CCCD from back QR: {cccd}")
                    return cccd, None

        # --- Bước 2: ZXing trên mặt trước ---
        qr_text = _scan_qr_zxing(front_bytes)
        if qr_text:
            cccd = _extract_cccd_from_qr(qr_text)
            if cccd:
                logger.info(f"[eKYC] Extracted CCCD from front QR: {cccd}")
                return cccd, None

        # --- Bước 3: PaddleOCR mặt trước ---
        logger.info("[eKYC] QR scan failed, trying PaddleOCR on front image...")
        cccd = _ocr_front_image(front_bytes)
        if cccd:
            logger.info(f"[eKYC] Extracted CCCD via PaddleOCR: {cccd}")
            return cccd, None

        return None, (
            "Không thể tự động đọc số CCCD từ ảnh. "
            "Vui lòng đảm bảo ảnh rõ nét, đủ sáng và không bị che khuất, "
            "hoặc nhập trực tiếp số CCCD bên dưới."
        )

    @staticmethod
    async def upload_image(image_bytes: bytes, filename: str) -> str:
        """Lưu trữ ảnh qua ImgBB, fallback tự động lưu vào thư mục tĩnh /uploads nếu không có key"""
        if settings.IMGBB_API_KEY:
            url = "https://api.imgbb.com/1/upload"
            data = {"key": settings.IMGBB_API_KEY}
            files = {"image": (filename, image_bytes)}
            try:
                async with httpx.AsyncClient() as client:
                    response = await client.post(url, data=data, files=files, timeout=15.0)
                    if response.status_code == 200:
                        resp_data = response.json()
                        if resp_data.get("data", {}).get("url"):
                            return resp_data["data"]["url"]
            except Exception:
                pass

        # Fallback: Lưu trực tiếp vào thư mục uploads của server
        import os
        upload_dir = "uploads"
        os.makedirs(upload_dir, exist_ok=True)
        file_path = os.path.join(upload_dir, filename)
        with open(file_path, "wb") as f:
            f.write(image_bytes)
        return f"http://localhost:8000/uploads/{filename}"
