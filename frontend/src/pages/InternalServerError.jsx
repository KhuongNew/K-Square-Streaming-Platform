import React from 'react';
import { useNavigate } from 'react-router-dom';
import '../assets/css/errorPages.css';

const InternalServerError = () => {
  const navigate = useNavigate();

  return (
    <div className="error-container">
      <div className="error-content">
        <h1 className="error-code code-500">500</h1>
        <h2 className="error-title">Lỗi hệ thống</h2>
        <p className="error-description">
          Máy chủ đã gặp sự cố bất ngờ. <br />
          Chúng tôi đang cố gắng khắc phục, vui lòng thử lại sau vài phút.
        </p>
        <div className="error-actions">
          <button 
            className="error-btn btn-primary color-500" 
            onClick={() => window.location.reload()}
          >
            Tải lại trang
          </button>
          <button 
            className="error-btn btn-secondary" 
            onClick={() => navigate('/')}
          >
            Về Trang chủ
          </button>
        </div>
      </div>
    </div>
  );
};

export default InternalServerError;