# Kiểm duyệt phiên đấu giá bằng Gemini

Gemini đánh giá mức độ phù hợp của tên, mô tả, danh mục và ảnh vật phẩm. Kết quả chỉ hỗ trợ kiểm duyệt nội dung. Việc xác minh người bán, quyền sở hữu và tính xác thực của vật phẩm nằm ngoài phạm vi của bước này.

## Cấu hình

Đặt các biến trong `.env` ở thư mục gốc. [Docker Compose](docker-compose.yml) truyền cấu hình cho backend và worker. Các giá trị đã lưu trong `moderation_settings` với `_id` là `runtime` có thể ghi đè cấu hình ban đầu. Xem giá trị đang dùng tại [trang kiểm duyệt](http://localhost:5173/admin/moderation).

| Biến | Mặc định | Tác dụng |
| --- | --- | --- |
| `GEMINI_API_KEY` | Trống | Khóa dùng ở backend và worker. Thiếu khóa thì Admin duyệt thủ công. |
| `GEMINI_FREE_TIER_DATA_CONSENT` | `false` | Chỉ cho phép gửi dữ liệu khi đã bật. |
| `AI_MODERATION_ENABLED` | `true` | Bật xử lý nội dung bằng AI khi đủ cấu hình. |
| `AUTO_APPROVAL_ENABLED` | `true` | Cho phép tự duyệt khi kết quả đã qua kiểm tra là `APPROVE`. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Tên mô hình ứng dụng thử đầu tiên. |
| `AI_MODERATION_TIMEOUT` | `60` | Thời gian chờ tính bằng giây. |
| `AI_MODERATION_MAX_RETRIES` | `3` | Số lần thử lại tối đa cho lỗi tạm thời. |
| `AI_DAILY_REQUEST_LIMIT`, `AI_PER_MINUTE_REQUEST_LIMIT` | `30`, `5` | Giới hạn nội bộ theo ngày và phút, dùng chung qua Redis. |

Để mọi kết quả đề xuất duyệt đều qua Admin, đặt `AUTO_APPROVAL_ENABLED=false` và kiểm tra cài đặt trên dashboard. Chỉ bật gửi dữ liệu sau khi xem [điều khoản sử dụng dữ liệu của nhà cung cấp](https://ai.google.dev/gemini-api/docs/pricing). Dùng nội dung mẫu được phép chia sẻ khi thử kết nối.

## Từ lúc đăng đến lúc mở phiên

1. Người bán đăng hoặc gửi lại phiên. API nhận tối đa 10 ảnh JPEG, PNG hoặc WebP, mỗi ảnh tối đa 5 MB. Tổng dung lượng sau khi xử lý tối đa 15 MB. Bản ảnh dùng cho kiểm duyệt được mã hóa lại thành JPEG.
2. Backend ghi lịch sử vào `auction_moderations`. Ảnh tạm nằm trong `auction_moderation_images` với thời hạn hai ngày. Thời hạn này chỉ áp dụng cho bản ảnh kiểm duyệt.
3. Nếu tắt AI, thiếu khóa hoặc chưa cho phép gửi dữ liệu, phiên chuyển sang `PENDING_REVIEW`. Nếu đủ điều kiện, backend gửi mã lượt kiểm duyệt qua Redis cho Celery. Worker kiểm tra phiên bản nội dung và đọc ảnh từ MongoDB.
4. Backend kiểm tra kết quả theo schema. Nếu dữ liệu thiếu, lỗi hoặc mâu thuẫn, Admin cần xem xét. Phiên mới chỉ được công khai sau khi có trạng thái kiểm duyệt `APPROVED` hoặc `AUTO_APPROVED`.
5. Trạng thái kiểm duyệt tách biệt với trạng thái đấu giá. Phiên đã duyệt vẫn chờ giờ mở. Nếu lịch cũ đã qua, người bán kiểm tra yêu cầu xác nhận lịch mới tại `/my-auctions`.

| Kết quả | Hành động |
| --- | --- |
| `APPROVE` | Chuyển sang `AUTO_APPROVED` nếu bật tự duyệt, nếu tắt sẽ chờ Admin. |
| `NEEDS_REVISION` | Người bán xem lý do, chỉnh nội dung hoặc ảnh và gửi lại. |
| `REVIEW` hoặc lỗi sau các lần thử lại | Chuyển sang `PENDING_REVIEW` để Admin quyết định. |

## Xử lý phiên chờ duyệt

Tại `/admin/moderation`, Admin có thể xem ảnh, các tiêu chí và lịch sử, sau đó duyệt, từ chối, yêu cầu sửa hoặc chạy lại. Cần nhập lý do khi từ chối hoặc yêu cầu sửa. Nếu ảnh tạm đã hết hạn, yêu cầu người bán gửi lại ảnh.

Khi phiên bị kẹt, kiểm tra `docker compose ps` và `docker compose logs -f backend worker`. [Dịch vụ Gemini](backend/app/services/moderation/gemini_service.py) có thể thử mô hình dự phòng khi mô hình chính không khả dụng. [Worker](backend/app/worker/moderation_tasks.py) giới hạn số lần thử lại và kiểm tra `moderation_id` cùng phiên bản để tránh ghi kết quả cũ lên nội dung mới.

## Kiểm thử

Từ `backend/`, chạy `python -m unittest discover -s tests -p 'test_moderation_schema.py' -v` để kiểm tra schema và quy tắc quyết định. Kiểm tra kết nối đến nhà cung cấp là bước riêng trên trang quản trị.
