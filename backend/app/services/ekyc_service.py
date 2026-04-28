import httpx
from fastapi import HTTPException
from app.core.config import settings

class EkycService:
    @staticmethod
    async def extract_id_card(image_bytes: bytes) -> str:
        """Sử dụng FPT.AI Vision để bóc tách số CCCD từ ảnh"""
        url = "https://api.fpt.ai/vision/idr/vnm"
        headers = {
            "api-key": settings.FPTAI_API_KEY
        }
        
        files = {'image': ('id_card.jpg', image_bytes, 'image/jpeg')}
        
        async with httpx.AsyncClient() as client:
            try:
                response = await client.post(url, headers=headers, files=files, timeout=15.0)
            except httpx.RequestError:
                raise HTTPException(status_code=500, detail="Lỗi kết nối đến FPT.AI")
                
            if response.status_code != 200:
                raise HTTPException(status_code=400, detail=f"FPT.AI từ chối phân tích ảnh. Lỗi hãng trả về: {response.text}")
                
            data = response.json()
            if data.get("errorCode") != 0 or not data.get("data"):
                raise HTTPException(status_code=400, detail="Không thể bóc tách CCCD hợp lệ, vui lòng chụp lại")
                
            # Lấy trường "id" của CCCD
            return data["data"][0]["id"]
            
    @staticmethod
    async def upload_image(image_bytes: bytes, filename: str) -> str:
        """Lưu trữ ảnh qua ImgBB lấy đường dẫn tuyệt đối"""
        url = "https://api.imgbb.com/1/upload"
        data = {
            "key": settings.IMGBB_API_KEY,
        }
        files = {
            "image": (filename, image_bytes)
        }
        
        async with httpx.AsyncClient() as client:
            try:
                response = await client.post(url, data=data, files=files, timeout=15.0)
            except httpx.RequestError:
                raise HTTPException(status_code=500, detail="Lỗi kết nối máy chủ Image Hosting")
                
            if response.status_code != 200:
                raise HTTPException(status_code=500, detail=f"Lỗi lưu trữ hình ảnh lên server ImgBB. Lỗi hãng trả về: {response.text}")
                
            resp_data = response.json()
            return resp_data["data"]["url"]
