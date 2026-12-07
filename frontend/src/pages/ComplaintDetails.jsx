
import { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { API_URL, getImageUrl } from '../config/api';
import { X, ZoomIn } from 'lucide-react';
import AdminComplaintActions from '../components/AdminComplaintActions';
import './ComplaintDetails.css';

function ComplaintDetails() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [complaint, setComplaint] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusSaving, setStatusSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [selectedImage, setSelectedImage] = useState(null);

  const token = localStorage.getItem('token');

  useEffect(() => {
    const fetchComplaint = async () => {
      try {
        const response = await fetch(`${API_URL}/admin/all`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || 'Unable to load complaint');
        }

        const selectedComplaint = (data.complaints || []).find(
          (item) => item._id === id
        );

        if (!selectedComplaint) {
          throw new Error('Complaint not found');
        }

        setComplaint(selectedComplaint);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    if (!token) {
      navigate('/login');
      return;
    }

    fetchComplaint();
  }, [id, token, navigate]);

  // Close image preview using Escape key
  useEffect(() => {
    if (!selectedImage) return;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSelectedImage(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedImage]);

  const handleStatusChange = async (newStatus) => {
    try {
      setStatusSaving(true);
      setStatusMessage('');

      const response = await fetch(`${API_URL}/admin/${id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: newStatus })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to update status');
      }

      setComplaint((previous) => ({
        ...previous,
        status: data.complaint?.status || newStatus
      }));

      setStatusMessage('Complaint status updated successfully!');
    } catch (err) {
      setStatusMessage(err.message);
    } finally {
      setStatusSaving(false);
    }
  };

  const renderPhoto = (image, title, alt) => {
    if (!image) return null;

    const imageUrl = getImageUrl(image);

    return (
      <div className="details-photo-card">
        <h3>{title}</h3>

        <button
          type="button"
          className="details-image-button"
          onClick={() => setSelectedImage({ url: imageUrl, title })}
          aria-label={`View full ${title.toLowerCase()} photo`}
        >
          <img
            className="details-image"
            src={imageUrl}
            alt={alt}
          />

          <span className="details-image-hint">
            <ZoomIn size={17} />
            Click to view full image
          </span>
        </button>
      </div>
    );
  };

  if (loading) {
    return <div className="details-page">Loading complaint details...</div>;
  }

  if (error) {
    return (
      <div className="details-page">
        <p>{error}</p>
        <button onClick={() => navigate('/admin-dashboard')}>
          Back to Dashboard
        </button>
      </div>
    );
  }

  if (!complaint) return null;

  return (
    <div className="details-page">
      <div className="details-container">

        <Link to="/admin-dashboard" className="details-back">
          ← Back to Dashboard
        </Link>

        <div className="details-heading">
          <p>CIVISYNQ ADMIN PANEL</p>
          <h1>Complaint Details</h1>
          <span>Complete information about the reported civic issue.</span>
        </div>

        <div className="details-card">
          <h2>{complaint.title}</h2>

          <span className={`details-status ${complaint.status.toLowerCase().replace(' ', '-')}`}>
            {complaint.status}
          </span>

          <div className="details-photos">
            {renderPhoto(
              complaint.beforeImage || complaint.image,
              'Before Repair',
              'Before repair evidence'
            )}

            {renderPhoto(
              complaint.afterImage,
              'After Repair',
              'After repair evidence'
            )}
          </div>

          {complaint.afterImage && (
            <small>
              Uploaded: {complaint.afterImageUploadedAt
                ? new Date(complaint.afterImageUploadedAt).toLocaleString()
                : 'Date unavailable'}
            </small>
          )}

          <div className="details-section">
            <h3>Issue Information</h3>
            <p><strong>Category:</strong> {complaint.category}</p>
            <p><strong>Description:</strong> {complaint.description}</p>
            <p><strong>Location:</strong> {complaint.location}</p>
            <p><strong>Latitude:</strong> {complaint.latitude ?? 'Not available'}</p>
            <p><strong>Longitude:</strong> {complaint.longitude ?? 'Not available'}</p>
            <p><strong>Submitted:</strong> {new Date(complaint.createdAt).toLocaleString()}</p>
            <p><strong>Severity estimate:</strong> {complaint.severityLevel || 'Moderate'}</p>
            <p><strong>Estimated people affected:</strong> {complaint.affectedPeopleEstimate || 1}</p>
            <p><strong>Responsible department:</strong> {complaint.department || 'Not assigned'}</p>
            <p><strong>Assigned staff:</strong> {complaint.assignedStaff || 'Not assigned'}</p>
            <p><strong>Ward:</strong> {complaint.ward || 'Not assigned'}</p>
            <p><strong>SLA target:</strong> {complaint.slaDueAt ? new Date(complaint.slaDueAt).toLocaleString() : 'Not available'}</p>
            <p><strong>Escalated:</strong> {complaint.escalatedAt ? new Date(complaint.escalatedAt).toLocaleString() : 'No'}</p>
          </div>

          <div className="details-section">
            <h3>Citizen Information</h3>
            <p><strong>Name:</strong> {complaint.reportedBy?.fullName || 'Unknown'}</p>
            <p><strong>Email:</strong> {complaint.reportedBy?.email || 'Not available'}</p>
          </div>

          <div className="details-section">
            <h3>Update Complaint Status</h3>

            <select
              value={complaint.status}
              onChange={(event) => handleStatusChange(event.target.value)}
              disabled={statusSaving}
              style={{
                padding: '12px',
                width: '100%',
                maxWidth: '300px',
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                fontSize: '15px'
              }}
            >
              <option value="Pending">Pending</option>
              <option value="In Progress">In Progress</option>
              <option value="Resolved" disabled={!complaint.afterImage}>
                Resolved (requires after photo)
              </option>
            </select>

            {statusSaving && <p>Updating status...</p>}

            {statusMessage && (
              <p style={{
                color: statusMessage.includes('successfully') ? 'green' : 'red'
              }}>
                {statusMessage}
              </p>
            )}
          </div>

          <div className="details-section">
            <h3>Department Assignment & Repair Evidence</h3>
            <AdminComplaintActions
              complaint={complaint}
              onUpdated={(updated) => setComplaint(previous => ({
                ...previous,
                ...updated
              }))}
            />
          </div>

          <div className="details-section">
            <h3>Transparent Complaint Lifecycle</h3>

            {(complaint.lifecycleHistory || []).length === 0 ? (
              <p>No lifecycle events recorded yet.</p>
            ) : (
              <ol>
                {[...(complaint.lifecycleHistory || [])]
                  .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
                  .map((event, index) => (
                    <li key={event._id || index} style={{ marginBottom: 10 }}>
                      <strong>{event.event}</strong>
                      <p>{event.details}</p>
                      <small>{new Date(event.createdAt).toLocaleString()}</small>
                    </li>
                  ))}
              </ol>
            )}
          </div>

          {complaint.latitude != null && complaint.longitude != null && (
            <div className="details-section">
              <h3>Issue Coordinates</h3>
              <p>{complaint.latitude}, {complaint.longitude}</p>
              <a
                href={`https://www.openstreetmap.org/?mlat=${complaint.latitude}&mlon=${complaint.longitude}#map=17/${complaint.latitude}/${complaint.longitude}`}
                target="_blank"
                rel="noreferrer"
              >
                View location on OpenStreetMap
              </a>
            </div>
          )}

        </div>
      </div>

      {/* Full image preview */}
      {selectedImage && (
        <div
          className="image-lightbox"
          onClick={() => setSelectedImage(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Full image preview"
        >
          <button
            type="button"
            className="image-lightbox-close"
            onClick={() => setSelectedImage(null)}
            aria-label="Close image preview"
          >
            <X size={28} />
          </button>

          <div
            className="image-lightbox-content"
            onClick={(event) => event.stopPropagation()}
          >
            <p>{selectedImage.title}</p>

            <img
              src={selectedImage.url}
              alt={selectedImage.title}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default ComplaintDetails;
