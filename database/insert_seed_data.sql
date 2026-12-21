INSERT INTO nhom_hang VALUES
('NH01', N'Đồ uống', N'Nước giải khát, sữa, cà phê'),
('NH02', N'Lương thực', N'Gạo, ngũ cốc, thực phẩm khô'),
('NH03', N'Gia vị', N'Dầu ăn, nước mắm, gia vị nấu ăn');

INSERT INTO hang_hoa (maSKU, maNhom, maVach, tenHang, giaNhap, giaBanLe, giaBanSi, tonKhaDung, tonToiThieu, isDeleted) VALUES
('SP001', 'NH01', '8934588012112', N'Coca-Cola Lon 330ml', 7000, 10000, 8500, 120, 30, 0),
('SP002', 'NH02', '8935001712345', N'Gạo ST25 Túi 5kg', 145000, 178000, 162000, 12, 15, 0),
('SP003', 'NH03', '8934988011223', N'Dầu ăn Neptune 2L', 98000, 118000, 108000, 45, 10, 0),
('SP004', 'NH01', '8934673123456', N'Sữa tươi Vinamilk 1L (Thùng)', 285000, 330000, 305000, 48, 15, 0),
('SP005', 'NH03', '8934822101122', N'Nước mắm Nam Ngư 750ml', 36000, 45000, 40500, 14, 20, 0),
('SP006', 'NH01', '8935024188990', N'Cà phê G7 3in1 Hộp 21 gói', 52000, 66000, 59000, 0, 10, 1);

INSERT INTO nhom_khach_hang VALUES
('NKH01', N'Khách lẻ', 0.00),
('NKH02', N'Khách VIP', 5.00),
('NKH03', N'Đại lý mua sỉ', 8.00);

INSERT INTO khach_hang VALUES
('KH000', 'NKH01', N'Khách vãng lai tại quầy', NULL, N'Mặc định hệ thống', 0, 0),
('KH001', 'NKH02', N'Nguyễn Văn An', '0912345678', N'Quận 1, TP.HCM', 10000000, 0),
('KH002', 'NKH03', N'Đại lý Tạp hóa Minh', '0988776655', N'Quận 3, TP.HCM', 50000000, 18500000),
('KH003', 'NKH02', N'Nguyễn Thị Mai Hương', '0903112233', N'Quận 7, TP.HCM', 10000000, 0),
('KH004', 'NKH03', N'Siêu thị Mini Hoàng Phát', '0977445566', N'Bình Thạnh, TP.HCM', 50000000, 12000000);

INSERT INTO nhan_vien VALUES
('NV01', N'Trần Thị Bình', N'Thu ngân', '0901111111', 1),
('NV02', N'Lê Minh Tuấn', N'Quản lý', '0902222222', 1),
('NV03', N'Phạm Văn Cường', N'Nhân viên kho', '0903333333', 1),
('NV04', N'Hoàng Lan Anh', N'Ban Giám đốc', '0904444444', 1);

INSERT INTO tai_khoan VALUES
('TK01', 'NV01', 'binh.bh', '$2b$10$hashedpassword_pos', 'BAN_HANG', 1),
('TK02', 'NV02', 'tuan.ql', '$2b$10$hashedpassword_mgr', 'QUAN_LY', 1),
('TK03', 'NV03', 'cuong.kho', '$2b$10$hashedpassword_kho', 'KHO', 1),
('TK04', 'NV04', 'anh.gd', '$2b$10$hashedpassword_gd', 'QUAN_LY', 1);

INSERT INTO nha_cung_cap VALUES
('NCC01', N'Công ty TNHH Nước Giải Khát ABC', '02838111222', N'KCN Tân Bình, TP.HCM'),
('NCC02', N'NCC Lương Thực Miền Tây', '02923888999', N'Cần Thơ'),
('NCC03', N'NCC Vinamilk Miền Bắc', '02437666555', N'Hà Nội');
GO
