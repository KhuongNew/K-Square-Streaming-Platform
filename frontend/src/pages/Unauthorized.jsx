import React from 'react';
import { useNavigate } from 'react-router-dom';
import '../assets/css/errorPages.css'; 

const Unauthorized = () => {
  const navigate = useNavigate();

  return (
    <div className="error-container">
      <div className="error-content">
        <h1 className="error-code code-401">401</h1>
        <h2 className="error-title">Chưa xác thực danh tính</h2>
        <p className="error-description">
          Phiên đăng nhập của bạn đã hết hạn hoặc bạn chưa đăng nhập. <br />
          Vui lòng đăng nhập lại để tiếp tục truy cập.
        </p>
        <div className="error-actions">
          <button 
            className="error-btn btn-primary color-401" 
            onClick={() => navigate('/login')}
          >
            Đăng nhập ngay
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

export default Unauthorized;