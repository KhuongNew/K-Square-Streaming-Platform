import React from 'react';
import { useNavigate } from 'react-router-dom';
import '../assets/css/errorPages.css'; // Đường dẫn tới file CSS dùng chung mới của bạn

const NotFound = () => {
  const navigate = useNavigate();

  return (
    <div className="error-container">
      <div className="error-content">
        {/* Số 404 lớn ở trung tâm sử dụng class màu tím/xanh gốc */}
        <h1 className="error-code code-404">404</h1>
        
        {/* Tiêu đề thông báo lỗi */}
        <h2 className="error-title">Không tìm thấy trang</h2>
        
        {/* Đoạn văn tả chi tiết */}
        <p className="error-description">
          Trang bạn đang tìm kiếm không tồn tại, đã bị xóa, <br />
          hoặc thông tin đường dẫn (URL) không chính xác.
        </p>
        
        {/* Khối chứa 2 nút bấm điều hướng */}
        <div className="error-actions">
          <button 
            className="error-btn btn-primary color-401" /* Dùng chung dải màu tím của nhóm 404/401 */
            onClick={() => navigate('/')}
          >
            Quay lại Trang chủ
          </button>
          
          <button 
            className="error-btn btn-secondary" 
            onClick={() => navigate(-1)}
          >
            Quay lại trang trước
          </button>
        </div>
      </div>
    </div>
  );
};

export default NotFound;