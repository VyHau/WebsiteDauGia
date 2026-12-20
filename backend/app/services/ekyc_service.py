"""Read the CCCD number from the two uploaded images without logging identity data."""
import io
import logging
import re
from threading import Lock
from typing import Optional, Tuple

import httpx
import zxingcpp
from fastapi import HTTPException
from PIL import Image, ImageOps
from starlette.concurrency import run_in_threadpool

from app.core.config import settings

logger = logging.getLogger(__name__)
MAX_IMAGE_BYTES = 10 * 1024 * 1024
_ocr_instance = None
_ocr_lock = Lock()


def _get_ocr():
    global _ocr_instance
    if _ocr_instance is None:
        from paddleocr import PaddleOCR
        _ocr_instance = PaddleOCR(use_angle_cls=False, lang="en", show_log=False, cpu_threads=2)
    return _ocr_instance


def _decode_image(data: bytes, side: str) -> Image.Image:
    try:
        with Image.open(io.BytesIO(data)) as image:
            if image.width * image.height > 25_000_000:
                raise HTTPException(400, f"Độ phân giải ảnh {side} quá lớn. Vui lòng chọn ảnh nhỏ hơn.")
            image.thumbnail((3000, 3000), Image.Resampling.LANCZOS)
            return ImageOps.exif_transpose(image).convert("RGB")
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise HTTPException(400, f"Không mở được ảnh {side} CCCD. Vui lòng chọn lại ảnh JPG hoặc PNG.") from None


def _extract_cccd_from_qr(text: str) -> Optional[str]:
    # Only the first field is the card number. Other fields can contain a former ID.
    first = text.partition("|")[0].strip()
    return first if re.fullmatch(r"[0-9]{12}", first) else None


def _scan_qr_zxing(image: Image.Image) -> Optional[str]:
    try:
        for code in zxingcpp.read_barcodes(image, formats=zxingcpp.BarcodeFormat.QRCode):
            number = _extract_cccd_from_qr(code.text or "")
            if number:
                return number
    except Exception as exc:
        logger.warning("CCCD QR reader failed (%s)", type(exc).__name__)
    return None


def _number_from_ocr(results) -> Optional[str]:
    # Keep the lines separate so dates and unrelated fields cannot be joined.
    numbers = set()
    for page in results or []:
        for _, (text, confidence) in page or []:
            if confidence < 0.8:
                continue
            compact = re.sub(r"(?<=[0-9])[ \t]+(?=[0-9])", "", text)
            numbers.update(re.findall(r"(?<![0-9])[0-9]{12}(?![0-9])", compact))
    return numbers.pop() if len(numbers) == 1 else None


def _ocr_front_image(image: Image.Image) -> Optional[str]:
    import numpy as np

    image.thumbnail((1800, 1800), Image.Resampling.LANCZOS)
    # Paddle's shared predictor must not run multiple requests concurrently.
    with _ocr_lock:
        ocr = _get_ocr()
        return _number_from_ocr(ocr.ocr(np.array(image), cls=False))


def _read_card(front_bytes: bytes, back_bytes: bytes) -> Tuple[Optional[str], Optional[str]]:
    # Decode both sides before accepting any number or storing the files.
    with _decode_image(front_bytes, "mặt trước") as front, _decode_image(back_bytes, "mặt sau") as back:
        front_number = _scan_qr_zxing(front)
        back_number = _scan_qr_zxing(back)
        if front_number and back_number and front_number != back_number:
            return None, "Hai mã QR không khớp. Vui lòng chọn hai mặt của cùng một CCCD."
        if front_number or back_number:
            return front_number or back_number, None
        try:
            number = _ocr_front_image(front)
        except Exception as exc:
            logger.error("CCCD OCR unavailable (%s)", type(exc).__name__)
            raise HTTPException(503, "Dịch vụ đọc chữ đang gặp lỗi. Vui lòng chụp rõ mã QR hoặc thử lại sau.") from None
        if number:
            return number, None
        return None, (
            "Không đọc được số CCCD. Hãy chụp lại mặt trước, giữ rõ 12 chữ số và mã QR, "
            "tránh lóa sáng hoặc cắt mất góc thẻ."
        )


class EkycService:
    @staticmethod
    async def extract_id_card(front_bytes: bytes, back_bytes: bytes) -> Tuple[Optional[str], Optional[str]]:
        return await run_in_threadpool(_read_card, front_bytes, back_bytes)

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
