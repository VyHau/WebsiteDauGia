# Gemini AI Auction Moderation

Hướng dẫn triển khai và vận hành kiểm duyệt nội dung phiên đấu giá bằng Gemini trong The Curator.

## Tổng quan

Khi Customer đăng phiên hoặc gửi lại nội dung, backend kiểm tra ảnh đầu vào, lưu phiên với moderation `PENDING`, rồi đẩy một Celery task vào Redis. Worker lấy tên, mô tả, danh mục và toàn bộ ảnh, gửi một request multimodal có JSON schema tới Gemini. Backend kiểm tra JSON bằng Pydantic và tự quyết định trạng thái; Gemini không có quyền truy cập database.

Gemini chỉ hỗ trợ đánh giá nội dung và độ liên quan/chất lượng ảnh. Không đánh giá người bán, eKYC, giá, lịch sử, độ thật, giá trị, quyền sở hữu hoặc nguồn gốc pháp lý của vật phẩm. Không triển khai risk score hoặc hệ thống trusted seller.

## Kiến trúc và luồng

```text
Customer → FastAPI → MongoDB (auction + moderation history + short-lived image bytes)
                    └→ Redis → Celery worker → Gemini API
Admin ← REST/Notification/WebSocket ← kết quả đã validate
```

1. API lưu auction ở lifecycle `PENDING`, tách biệt với moderation status.
2. Mỗi lượt có `moderation_id` và `moderation_version`; Celery chỉ nhận moderation ID.
3. Worker lấy ảnh tạm trong Mongo, giới hạn request qua Redis dùng chung giữa các worker, kiểm tra phiên bản và gửi nội dung tới Gemini.
4. Chỉ `AUTO_APPROVED`/`APPROVED` được công khai. Scheduler không mở auction chưa duyệt; nếu đã quá giờ, yêu cầu người bán xác nhận lịch mới.
5. Kết quả lỗi, thiếu, mâu thuẫn, thiếu key, chưa đồng ý điều khoản hoặc hết quota đều fail-closed sang `PENDING_REVIEW`.

Trạng thái moderation: `PENDING`, `PROCESSING`, `AUTO_APPROVED`, `PENDING_REVIEW`, `APPROVED`, `NEEDS_REVISION`, `REJECTED`. Lịch sử nằm trong `auction_moderations`. Ảnh đầu vào đã re-encode và bỏ metadata nằm trong `auction_moderation_images`, TTL hai ngày. Mongo indexes được bổ sung khi `init_db()` chạy, không reset dữ liệu.

## Tiêu chí và quyết định

Gemini đánh giá tên/mô tả phù hợp, đủ thông tin, spam/nội dung phản cảm/dấu hiệu lừa đảo, sự phù hợp danh mục, mức liên quan của ảnh, ảnh khớp mô tả, chất lượng, vật phẩm bị cấm và mâu thuẫn giữa ảnh. Mỗi tiêu chí có thể chưa xác định. Nếu tiêu chí quan trọng unknown, JSON lỗi hoặc các cờ mâu thuẫn, backend ép `REVIEW`.

- `APPROVE`: chỉ thành `AUTO_APPROVED` khi cài đặt auto approval bật; mặc định tắt nên chuyển `PENDING_REVIEW`.
- `NEEDS_REVISION`: lưu lý do/gợi ý và thông báo người đăng.
- `REVIEW`, lỗi API, timeout, quota, safety block: `PENDING_REVIEW`, chờ Admin.
- Admin có thể duyệt, từ chối, yêu cầu sửa hoặc chạy lại. Từ chối/yêu cầu sửa cần lý do; thao tác được ghi audit.

## Model và điều khoản dữ liệu

Model mặc định là `gemini-3.5-flash-lite`, hiện được tài liệu Gemini liệt kê. Model và free-tier eligibility có thể thay đổi theo project; quota thực tế do Google cấp, không được bảo đảm. Giới hạn 30 request/ngày và 5/phút là giới hạn ứng dụng, dùng chung Redis, không phải quota chính thức của Google. Không có model trả phí dự phòng và không bật Cloud Billing trong mã này.

Google ghi rõ dữ liệu của Free Tier có thể được dùng để cải thiện sản phẩm; chỉ gửi dữ liệu demo được phép sử dụng nếu điều khoản hiện hành không phù hợp với dữ liệu Customer. Vì thế `GEMINI_FREE_TIER_DATA_CONSENT=false` mặc định. Bật consent trong Admin chỉ sau khi xem lại điều khoản và xác nhận dữ liệu được phép gửi. Auto approval cũng giữ tắt trong quá trình thử nghiệm.

Tham khảo: [Gemini models](https://ai.google.dev/gemini-api/docs/models), [pricing/data usage](https://ai.google.dev/gemini-api/docs/pricing), [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits), [structured output](https://ai.google.dev/gemini-api/docs/structured-output), [image understanding](https://ai.google.dev/gemini-api/docs/image-understanding).

## Cấu hình và chạy

1. Sao chép `.env.example` thành `.env` ở thư mục gốc. Đặt `GEMINI_API_KEY` của Google AI Studio; không ghi key trong frontend hoặc Git.
2. Để thử an toàn, `AUTO_APPROVAL_ENABLED=false`, `GEMINI_FREE_TIER_DATA_CONSENT=false`, dùng nội dung demo. Khi đã xem xét data terms, consent có thể được bật trong `/admin/moderation`.
3. Khởi động dịch vụ:

   ```powershell
   docker compose up -d --build
   docker compose logs -f backend worker
   ```

   Compose truyền cấu hình Gemini cho backend và worker. Worker chạy `celery -A app.worker.celery_app worker --loglevel=info`.

Biến bổ sung: `GEMINI_MODEL` (`gemini-3.5-flash-lite`), `AI_MODERATION_ENABLED`, `AUTO_APPROVAL_ENABLED`, `AI_MODERATION_TIMEOUT` (giây), `AI_MODERATION_MAX_RETRIES`, `AI_DAILY_REQUEST_LIMIT`, `AI_PER_MINUTE_REQUEST_LIMIT`. Ảnh giới hạn 5 MB mỗi tấm, tối đa 10 tấm và tổng ảnh đã xử lý 15 MB; chỉ JPEG/PNG/WebP được nhận, ảnh dùng cho AI được giải mã và re-encode JPEG để loại metadata. Không tải URL người dùng gửi về server; relist phải gửi lại ảnh.

## Admin và Customer

- Admin: `/admin/moderation`; bảng tổng hợp, tìm kiếm, lọc, sắp xếp, phân trang, chi tiết criteria pass/fail/unknown, model/kết quả/lịch sử, các quyết định có lý do, rerun và cài đặt runtime.
- API Admin: `GET /admin/moderation`, `/stats`, `/settings`, `/{auction_id}`; `PATCH /settings`; `POST /{auction_id}/decision`, `POST /{auction_id}/rerun`. Các route đều yêu cầu ADMIN RBAC.
- Customer: `/my-auctions`, API `GET /auctions/my`, `POST /auctions/my/{id}/resubmit`, `POST /auctions/my/{id}/confirm-schedule`. Customer chỉ sửa nội dung/ảnh khi auction còn PENDING và yêu cầu cần sửa/chờ xử lý; không thể sửa auction ACTIVE.
- Thông báo đi qua dịch vụ notification/WebSocket hiện có. API key không trả về Admin UI; chỉ có cờ đã/chưa cấu hình.

## Retry, idempotency và xử lý lỗi

Celery task idempotent theo moderation ID, khóa Redis ngắn hạn, version guard ngăn kết quả cũ ghi đè nội dung mới; điều kiện update ngăn AI ghi đè trạng thái quyết định của Admin. Timeout/429/5xx được retry có giới hạn và exponential backoff. Hết quota, API key không hợp lệ, thiếu cấu hình, JSON lỗi hoặc các lỗi không retry được chuyển hàng chờ Admin, không tự phê duyệt. Request count/error count và duration nằm trong history/stats. Ảnh tạm tự hết hạn sau hai ngày; Admin có thể yêu cầu người bán gửi lại nếu ảnh hết hạn.

## Kiểm thử

Unit tests tập trung vào Pydantic schema và quyết định fail-closed:

```powershell
cd backend
python -m unittest discover -s tests -v
```

Các test kết quả thực tế cần được ghi lại sau khi chạy trong môi trường có Python/dependencies. Không dùng dữ liệu Customer thật cho API thử Free Tier. Chưa thực hiện lời gọi Gemini thật; cần key, quyền Free Tier và consent phù hợp trước khi kiểm tra kết nối.

## Hạn chế

Gemini chỉ đưa gợi ý nội dung, không xác minh vật phẩm hay người bán và có thể sai. Auto approval mặc định tắt. Nếu scheduler gặp phiên đã tới giờ nhưng chưa duyệt, auction được giữ lại và người bán phải đặt lịch mới; các cơ chế ví, đặt cọc, thanh toán và hoàn tiền không đổi. Cần vận hành một worker Celery và Redis ổn định; MongoDB indexes được thêm lúc startup.
