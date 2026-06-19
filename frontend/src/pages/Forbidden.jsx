import React from 'react';
import { useNavigate } from 'react-router-dom';
import '../assets/css/errorPages.css';

const Forbidden = () => {
  const navigate = useNavigate();

  return (
    <div className="error-container">
      <div className="error-content">
        <h1 className="error-code code-403">403</h1>
        <h2 className="error-title">Truy cập bị từ chối</h2>
        <p className="error-description">
          Bạn không có quyền truy cập vào tài nguyên hoặc trang này. <br />
          Nếu nghĩ đây là lỗi, vui lòng liên hệ với Quản trị viên.
        </p>
        <div className="error-actions">
          <button 
            className="error-btn btn-primary color-403" 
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

export default Forbidden;