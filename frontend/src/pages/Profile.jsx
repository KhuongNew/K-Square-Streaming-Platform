// src/pages/Profile.jsx
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import axios from 'axios'; // Đảm bảo bạn đã install axios hoặc dùng fetch tương đương
import '../assets/css/profile.css';

// Cấu hình axios instance cơ bản nếu bạn chưa làm (hoặc import từ file config chung)
const api = axios.create({
  baseURL: 'http://localhost:4000', 
});

// Thêm interceptor để tự động đính kèm token từ store vào Header
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token') || useAuthStore.getState().token; 
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

function Profile() {
  const navigate = useNavigate();
  const storeUser = useAuthStore((state) => state.user);
  
  // States quản lý dữ liệu profile từ API
  const [profileData, setProfileData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  // States phục vụ việc Chỉnh sửa (Edit mode)
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editBio, setEditBio] = useState('');

  // States phục vụ quản lý Avatar
  const [avatarUrl, setAvatarUrl] = useState('/default_user_image.svg');
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [uploading, setUploading] = useState(false);
  
  const fileInputRef = useRef(null);

  // 1. Fetch thông tin Profile từ API
  const fetchProfile = async () => {
    try {
      setLoading(true);
      const response = await api.get('/api/auth/profile');
      const data = response.data;
      
      setProfileData(data);
      setEditName(data.name || data.displayName || '');
      setEditBio(data.bio || '');
      
      // Sau khi có thông tin profile, tải Avatar bảo mật dạng Blob
      if (data.avatar) {
        fetchAvatarBlob();
      } else {
        setAvatarUrl('/default_user_image.svg');
      }
      setLoading(false);
    } catch (err) {
      setError('Không thể tải thông tin tài khoản.');
      setLoading(false);
    }
  };

  // 2. GET avatar dưới dạng Blob (Có đính kèm Authorization)
  const fetchAvatarBlob = async () => {
    try {
      const response = await api.get('/api/auth/profile/avatar', {
        responseType: 'blob'
      });
      const blobUrl = URL.createObjectURL(response.data);
      setAvatarUrl(blobUrl);
    } catch (err) {
      console.error('Lỗi tải avatar bảo mật, sử dụng ảnh mặc định:', err);
      setAvatarUrl('/default_user_image.svg');
    }
  };

  useEffect(() => {
    fetchProfile();
    
    // Cleanup Object URL tránh tràn bộ nhớ
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, []);

  // 3. Xử lý lưu thay đổi thông tin cá nhân (PATCH)
  const handleSaveProfile = async () => {
    if (!editName.trim()) {
      alert('Tên hiển thị không được để trống.');
      return;
    }
    try {
      const response = await api.patch('/api/auth/profile', {
        displayName: editName, // hoặc 'name' tùy format Backend bạn định nghĩa
        bio: editBio
      });
      setProfileData(response.data);
      setIsEditing(false);
      alert('Cập nhật thông tin thành công!');
    } catch (err) {
      alert('Lỗi cập nhật thông tin: ' + (err.response?.data?.message || err.message));
    }
  };

  // Hủy thay đổi thông tin cá nhân
  const handleCancelEdit = () => {
    setEditName(profileData?.name || profileData?.displayName || '');
    setEditBio(profileData?.bio || '');
    setIsEditing(false);
  };

  // 4. Xử lý Chọn ảnh và Validate định dạng/Dung lượng (Frontend Preview)
  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    // Validate Định dạng: JPEG, PNG, WebP
    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      alert('Định dạng tệp không hợp lệ. Vui lòng chọn tệp JPEG, PNG hoặc WebP.');
      return;
    }

    // Validate Dung lượng: Tối đa 2 MiB (2 * 1024 * 1024 bytes)
    const maxSize = 2 * 1024 * 1024;
    if (file.size > maxSize) {
      alert('Dung lượng ảnh vượt quá 2 MiB. Vui lòng chọn ảnh nhẹ hơn.');
      return;
    }

    setSelectedFile(file);
    
    // Tạo Frontend Preview trực quan trước khi nhấn Upload
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
  };

  // 5. Upload Avatar lên Server (POST)
  const handleUploadAvatar = async () => {
    if (!selectedFile) return;

    const formData = new FormData();
    formData.append('avatar', selectedFile);

    try {
      setUploading(true);
      await api.post('/api/auth/profile/avatar', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      alert('Tải lên avatar thành công!');
      setSelectedFile(null);
      setPreviewUrl(null);
      fetchAvatarBlob(); // Tải lại ảnh mới từ Server dạng Blob
    } catch (err) {
      alert('Lỗi tải ảnh lên: ' + (err.response?.data?.message || err.message));
    } finally {
      setUploading(false);
    }
  };

  // 6. Xóa Avatar (DELETE)
  const handleDeleteAvatar = async () => {
    if (window.confirm('Bạn có chắc chắn muốn xóa ảnh đại diện hiện tại?')) {
      try {
        await api.delete('/api/auth/profile/avatar');
        alert('Đã xóa avatar thành công.');
        setAvatarUrl('/default_user_image.svg');
        if (previewUrl) {
          URL.revokeObjectURL(previewUrl);
          setPreviewUrl(null);
        }
        setSelectedFile(null);
      } catch (err) {
        alert('Lỗi khi xóa ảnh đại diện: ' + (err.response?.data?.message || err.message));
      }
    }
  };

  // Cấu hình hiển thị theo Role
  const getRoleConfig = (role) => {
    switch (role?.toLowerCase()) {
      case 'admin':
        return { title: 'Admin', icon: '/acc-admin.svg', className: 'admin', desc: 'Toàn quyền quản trị hệ thống' };
      case 'premium':
        return { title: 'Premium', icon: '/acc-pre.svg', className: 'premium', desc: 'Trải nghiệm âm nhạc không quảng cáo' };
      default:
        return { title: 'Free Plan', icon: '/acc-free.svg', className: 'free', desc: 'Tài khoản gói cơ bản' };
    }
  };

  if (loading) return <div className="profile-loading">Đang tải dữ liệu tài khoản...</div>;
  if (error) return <div className="profile-error">{error}</div>;

  const roleConfig = getRoleConfig(profileData?.role);

  return (
    <div className="profile-container">
      {/* KHỐI THÔNG TIN BÊN TRÁI & EDIT PROFILE */}
      <div className="profile-left">
        <div className="avatar-section">
          <div className="avatar-wrapper">
            <img 
              src={previewUrl || avatarUrl} 
              alt="User Avatar" 
              className="avatar-image" 
              onError={(e) => { e.target.src = '/default_user_image.svg'; }} 
            />
          </div>
          
          {/* Bộ điều khiển Avatar */}
          <div className="avatar-actions">
            <input 
              type="file" 
              ref={fileInputRef} 
              style={{ display: 'none' }} 
              accept=".jpg,.jpeg,.png,.webp"
              onChange={handleFileChange}
            />
            <button className="btn-avatar-select" onClick={() => fileInputRef.current.click()}>
              Chọn Avatar
            </button>
            
            {selectedFile && (
              <button className="btn-avatar-upload" onClick={handleUploadAvatar} disabled={uploading}>
                {uploading ? 'Đang lên...' : 'Upload Avatar'}
              </button>
            )}
            
            {profileData?.avatar && (
              <button className="btn-avatar-delete" onClick={handleDeleteAvatar}>
                Xóa Avatar
              </button>
            )}
          </div>
        </div>

        <div className="profile-info">
          {/* Không cho phép sửa Email và Role */}
          <p className="profile-email">✉ {profileData?.email}</p>
          <span className={`profile-role-badge ${roleConfig.className}`}>{roleConfig.title}</span>

          {!isEditing ? (
            <>
              <h2 className="profile-name">{profileData?.name || profileData?.displayName || 'Chưa đặt tên'}</h2>
              <p className="profile-bio">{profileData?.bio || 'Chưa có tiểu sử (Bio).'}</p>
              <button className="btn-edit-toggle" onClick={() => setIsEditing(true)}>Sửa thông tin</button>
            </>
          ) : (
            <div className="edit-profile-form">
              <div className="form-group">
                <label>Display Name:</label>
                <input 
                  type="text" 
                  value={editName} 
                  onChange={(e) => setEditName(e.target.value)}
                  maxLength={50}
                />
              </div>
              <div className="form-group">
                <label>Bio:</label>
                <textarea 
                  value={editBio} 
                  onChange={(e) => setEditBio(e.target.value)}
                  maxLength={160}
                  rows={3}
                />
              </div>
              <div className="edit-form-buttons">
                <button className="btn-save-changes" onClick={handleSaveProfile}>Lưu thay đổi</button>
                <button className="btn-cancel-changes" onClick={handleCancelEdit}>Hủy thay đổi</button>
              </div>
            </div>
          )}

          {/* Hiển thị Metadata Ngày tháng nếu API trả về */}
          <div className="profile-stats-meta">
            {profileData?.createdAt && (
              <div className="stat-item">
                <img src="/calendar.svg" alt="Calendar" className="stat-icon" onError={(e) => {e.target.style.display='none'}} />
                <span>Ngày tạo: {new Date(profileData.createdAt).toLocaleDateString('vi-VN')}</span>
              </div>
            )}
            {profileData?.updatedAt && (
              <div className="stat-item">
                <span>Cập nhật: {new Date(profileData.updatedAt).toLocaleDateString('vi-VN')}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* KHỐI GÓI DỊCH VỤ BÊN PHẢI */}
      <div className="profile-right-card">
        <div className="plan-details-wrapper">
          <div className={`plan-icon-container ${roleConfig.className}`}>
            <img src={roleConfig.icon} alt={`${roleConfig.title} Icon`} className="plan-icon" />
          </div>
          <div className="plan-text-info">
            <p className="plan-label">Current Plan</p>
            <h3 className={`plan-title ${roleConfig.className}`}>{roleConfig.title}</h3>
            <p className="plan-desc">{roleConfig.desc}</p>
          </div>
        </div>

        <div className="plan-actions">
          <button className="btn-manage-plan" onClick={() => profileData?.role === 'admin' ? navigate('/admin/media') : navigate('/plans')}>
            {profileData?.role === 'admin' ? 'Dashboard' : 'Manage Plan'}
          </button>
          <div className="renew-info">
            <p className="renew-label">
              {profileData?.role === 'free' ? 'Status' : profileData?.role === 'admin' ? 'Access' : 'Renews on'}
            </p>
            <p className={`renew-date ${roleConfig.className}`}>
              {profileData?.role === 'free' ? 'Lifetime' : profileData?.role === 'admin' ? 'Permanent' : (profileData?.expiresAt || 'N/A')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Profile;