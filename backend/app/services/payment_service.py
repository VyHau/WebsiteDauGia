# app/services/payment_service.py
import hashlib
import hmac
import urllib.parse
from datetime import datetime
import uuid
from app.core.config import settings # Chứa VNPAY_TMN_CODE, VNPAY_HASH_SECRET, MOMO_PARTNER_CODE, v.v.

def generate_vnpay_url(amount: int, reference_id: str, ip_address: str) -> str:
    """Tạo URL thanh toán VNPay"""
    vnp_Url = settings.VNPAY_URL
    vnp_TmnCode = settings.VNPAY_TMN_CODE
    vnp_HashSecret = settings.VNPAY_HASH_SECRET
    
    inputData = {
        "vnp_Version": "2.1.0",
        "vnp_Command": "pay",
        "vnp_TmnCode": vnp_TmnCode,
        "vnp_Amount": str(int(amount) * 100), # VNPay yêu cầu nhân 100
        "vnp_CreateDate": datetime.now().strftime('%Y%m%d%H%M%S'),
        "vnp_CurrCode": "VND",
        "vnp_IpAddr": ip_address,
        "vnp_Locale": "vn",
        "vnp_OrderInfo": f"Nap tien vao vi: {reference_id}",
        "vnp_OrderType": "other",
        "vnp_ReturnUrl": settings.VNPAY_RETURN_URL,
        "vnp_TxnRef": reference_id
    }
    
    # Sắp xếp và tạo chuỗi hash
    inputData = dict(sorted(inputData.items()))
    hash_data = urllib.parse.urlencode(inputData)
    vnp_SecureHash = hmac.new(vnp_HashSecret.encode('utf-8'), hash_data.encode('utf-8'), hashlib.sha512).hexdigest()
    
    payment_url = f"{vnp_Url}?{hash_data}&vnp_SecureHash={vnp_SecureHash}"
    return payment_url

def generate_momo_url(amount: int, reference_id: str) -> str:
    """Tạo URL thanh toán MoMo (Mô phỏng logic)"""
    # Logic chuẩn của MoMo yêu cầu gọi API (POST request) sang server MoMo để lấy payUrl
    # Dưới đây là kiến trúc tham khảo. Bạn cần cài thư viện `requests`
    import requests
    import json
    
    endpoint = settings.MOMO_ENDPOINT
    partnerCode = settings.MOMO_PARTNER_CODE
    accessKey = settings.MOMO_ACCESS_KEY
    secretKey = settings.MOMO_SECRET_KEY
    
    orderInfo = f"Nạp tiền ví: {reference_id}"
    redirectUrl = settings.MOMO_RETURN_URL
    ipnUrl = settings.MOMO_IPN_URL
    requestId = str(uuid.uuid4())
    
    rawSignature = f"accessKey={accessKey}&amount={int(amount)}&extraData=&ipnUrl={ipnUrl}&orderId={reference_id}&orderInfo={orderInfo}&partnerCode={partnerCode}&redirectUrl={redirectUrl}&requestId={requestId}&requestType=captureWallet"
    signature = hmac.new(secretKey.encode('utf-8'), rawSignature.encode('utf-8'), hashlib.sha256).hexdigest()
    
    data = {
        "partnerCode": partnerCode,
        "partnerName": "Test",
        "storeId": "MomoTestStore",
        "requestId": requestId,
        "amount": int(amount),
        "orderId": reference_id,
        "orderInfo": orderInfo,
        "redirectUrl": redirectUrl,
        "ipnUrl": ipnUrl,
        "lang": "vi",
        "extraData": "",
        "requestType": "captureWallet",
        "signature": signature
    }
    
    response = requests.post(endpoint, json=data)
    result = response.json()
    if result.get("resultCode") == 0:
        return result.get("payUrl")
    else:
        raise Exception(f"Lỗi từ MoMo: {result.get('message')}")
    
def verify_vnpay_signature(query_params: dict) -> bool:
    """Xác thực chữ ký VNPay (Dùng thuật toán SHA512)"""
    vnp_HashSecret = settings.VNPAY_HASH_SECRET
    received_hash = query_params.get("vnp_SecureHash")
    if not received_hash:
        return False

    # Lọc tham số và sắp xếp
    input_data = {k: v for k, v in query_params.items() if k.startswith("vnp_")}
    input_data.pop("vnp_SecureHash", None)
    input_data.pop("vnp_SecureHashType", None)
    input_data = dict(sorted(input_data.items()))

    # Hash data
    hash_data = urllib.parse.urlencode(input_data)
    calculated_hash = hmac.new(
        vnp_HashSecret.encode("utf-8"),
        hash_data.encode("utf-8"),
        hashlib.sha512
    ).hexdigest()

    return calculated_hash == received_hash

def verify_momo_signature(query_params: dict) -> bool:
    """Xác thực chữ ký MoMo (Dùng thuật toán SHA256)"""
    accessKey = settings.MOMO_ACCESS_KEY
    secretKey = settings.MOMO_SECRET_KEY
    received_signature = query_params.get("signature")
    
    if not received_signature:
        return False

    # Cấu trúc raw signature theo tài liệu MoMo chuẩn
    raw_signature = (
        f"accessKey={accessKey}"
        f"&amount={query_params.get('amount', '')}"
        f"&extraData={query_params.get('extraData', '')}"
        f"&message={query_params.get('message', '')}"
        f"&orderId={query_params.get('orderId', '')}"
        f"&orderInfo={query_params.get('orderInfo', '')}"
        f"&orderType={query_params.get('orderType', '')}"
        f"&partnerCode={query_params.get('partnerCode', '')}"
        f"&payType={query_params.get('payType', '')}"
        f"&requestId={query_params.get('requestId', '')}"
        f"&responseTime={query_params.get('responseTime', '')}"
        f"&resultCode={query_params.get('resultCode', '')}"
        f"&transId={query_params.get('transId', '')}"
    )
    
    calculated_signature = hmac.new(
        secretKey.encode("utf-8"),
        raw_signature.encode("utf-8"),
        hashlib.sha256
    ).hexdigest()

    return calculated_signature == received_signature