
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { API_URL, getImageUrl } from '../config/api';
import './MyComplaints.css';

const categories = [
  'Garbage',
  'Road Damage',
  'Electricity',
  'Water Supply',
  'Drainage',
  'Other'
];

function MyComplaints() {
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [sortOrder, setSortOrder] = useState('newest');

  // Edit complaint state
  const [editingComplaint, setEditingComplaint] = useState(null);
  const [editForm, setEditForm] = useState({
    title: '',
    category: 'Garbage',
    description: '',
    location: '',
    latitude: '',
    longitude: '',
    severityLevel: 'Moderate',
    affectedPeopleEstimate: '1'
  });
  const [editImage, setEditImage] = useState(null);
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState('');

  // Delete state
  const [deletingId, setDeletingId] = useState('');

  useEffect(() => {
    const fetchComplaints = async () => {
      try {
        const token = localStorage.getItem('token');

        if (!token) {
          throw new Error('Please log in to view your complaints.');
        }

        const response = await fetch(
          `${API_URL}/complaints/my-complaints`,
          {
            headers: {
              Authorization: `Bearer ${token}`
            }
          }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || 'Unable to load complaints');
        }

        setComplaints(data.complaints || []);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchComplaints();
  }, []);

  const submitVerification = async (complaintId, decision) => {
    const note =
      decision === 'still_exists'
        ? window.prompt('Tell the admin what is still wrong (optional):') || ''
        : '';

    try {
      const response = await fetch(
        `${API_URL}/intelligence/citizen/${complaintId}/verify`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${localStorage.getItem('token')}`
          },
          body: JSON.stringify({ decision, note })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || 'Unable to submit verification.'
        );
      }

      setComplaints((current) =>
        current.map((item) =>
          item._id === complaintId
            ? { ...item, ...data.complaint }
            : item
        )
      );

      window.alert(data.message);
    } catch (error) {
      window.alert(error.message);
    }
  };

  const getStatusClass = (status) => {
    if (status === 'Resolved') return 'resolved';
    if (status === 'In Progress') return 'in-progress';
    return 'pending';
  };

  const getProgressStep = (status) => {
    if (status === 'Resolved') return 3;
    if (status === 'In Progress') return 2;
    return 1;
  };

  // Open the edit form for a Pending complaint.
  const openEditForm = (complaint) => {
    if (complaint.status !== 'Pending') {
      window.alert('Only Pending complaints can be edited.');
      return;
    }

    setEditingComplaint(complaint);

    setEditForm({
      title: complaint.title || '',
      category: complaint.category || 'Garbage',
      description: complaint.description || '',
      location: complaint.location || '',
      latitude:
        complaint.latitude != null
          ? String(complaint.latitude)
          : '',
      longitude:
        complaint.longitude != null
          ? String(complaint.longitude)
          : '',
      severityLevel: complaint.severityLevel || 'Moderate',
      affectedPeopleEstimate: String(
        complaint.affectedPeopleEstimate || 1
      )
    });

    setEditImage(null);
    setEditError('');
  };

  const closeEditForm = () => {
    if (editLoading) return;

    setEditingComplaint(null);
    setEditImage(null);
    setEditError('');
  };

  const handleEditChange = (event) => {
    const { name, value } = event.target;

    setEditForm((current) => ({
      ...current,
      [name]: value
    }));
  };

  // Save edited complaint.
  const handleEditSubmit = async (event) => {
    event.preventDefault();

    if (!editingComplaint) return;

    if (editingComplaint.status !== 'Pending') {
      setEditError('Only Pending complaints can be edited.');
      return;
    }

    try {
      setEditLoading(true);
      setEditError('');

      const token = localStorage.getItem('token');

      if (!token) {
        throw new Error('Please log in again.');
      }

      const formData = new FormData();

      formData.append('title', editForm.title.trim());
      formData.append('category', editForm.category);
      formData.append('description', editForm.description.trim());
      formData.append('location', editForm.location.trim());
      formData.append('latitude', editForm.latitude);
      formData.append('longitude', editForm.longitude);
      formData.append('severityLevel', editForm.severityLevel);
      formData.append(
        'affectedPeopleEstimate',
        editForm.affectedPeopleEstimate
      );

      if (editImage) {
        formData.append('image', editImage);
      }

      const response = await fetch(
        `${API_URL}/complaints/${editingComplaint._id}`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`
          },
          body: formData
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || 'Unable to update complaint.'
        );
      }

      setComplaints((current) =>
        current.map((item) =>
          item._id === editingComplaint._id
            ? { ...item, ...data.complaint }
            : item
        )
      );

      setEditingComplaint(null);
      setEditImage(null);

      window.alert(data.message || 'Complaint updated successfully.');
    } catch (error) {
      setEditError(error.message);
    } finally {
      setEditLoading(false);
    }
  };

  // Delete only the citizen's own Pending complaint.
  const handleDeleteComplaint = async (complaint) => {
    if (complaint.status !== 'Pending') {
      window.alert('Only Pending complaints can be deleted.');
      return;
    }

    const confirmed = window.confirm(
      `Are you sure you want to permanently delete "${complaint.title}"?\n\nThis action cannot be undone.`
    );

    if (!confirmed) return;

    try {
      setDeletingId(complaint._id);

      const token = localStorage.getItem('token');

      if (!token) {
        throw new Error('Please log in again.');
      }

      const response = await fetch(
        `${API_URL}/complaints/${complaint._id}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || 'Unable to delete complaint.'
        );
      }

      setComplaints((current) =>
        current.filter((item) => item._id !== complaint._id)
      );

      window.alert(data.message || 'Complaint deleted successfully.');
    } catch (error) {
      window.alert(error.message);
    } finally {
      setDeletingId('');
    }
  };

  // Search, filter and sort complaints.
  const filteredComplaints = useMemo(() => {
    let result = [...complaints];

    const search = searchTerm.trim().toLowerCase();

    if (search) {
      result = result.filter((complaint) =>
        [
          complaint.title,
          complaint.description,
          complaint.location,
          complaint.category
        ].some((value) =>
          String(value || '').toLowerCase().includes(search)
        )
      );
    }

    if (statusFilter !== 'All') {
      result = result.filter(
        (complaint) => complaint.status === statusFilter
      );
    }

    if (categoryFilter !== 'All') {
      result = result.filter(
        (complaint) => complaint.category === categoryFilter
      );
    }

    result.sort((a, b) => {
      const dateA = new Date(a.createdAt).getTime() || 0;
      const dateB = new Date(b.createdAt).getTime() || 0;

      return sortOrder === 'newest'
        ? dateB - dateA
        : dateA - dateB;
    });

    return result;
  }, [
    complaints,
    searchTerm,
    statusFilter,
    categoryFilter,
    sortOrder
  ]);

  const clearFilters = () => {
    setSearchTerm('');
    setStatusFilter('All');
    setCategoryFilter('All');
    setSortOrder('newest');
  };

  return (
    <div className="my-complaints-page">
      <header className="complaints-header">
        <Link to="/dashboard" className="complaints-logo">
          CiviSynq
        </Link>

        <Link to="/dashboard" className="back-link">
          Back to Dashboard
        </Link>
      </header>

      <main className="complaints-container">
        <div className="complaints-heading">
          <p className="section-label">CITIZEN DASHBOARD</p>
          <h1>My Complaints</h1>
          <p>
            Track and manage the civic issues you have reported.
          </p>
        </div>

        {loading && (
          <p className="complaint-message">
            Loading your complaints...
          </p>
        )}

        {error && (
          <p className="complaint-error">{error}</p>
        )}

        {!loading && !error && complaints.length === 0 && (
          <div className="empty-complaints">
            <h2>No complaints yet</h2>
            <p>You haven't reported any civic issues.</p>

            <Link to="/report-issue" className="report-button">
              Report an Issue
            </Link>
          </div>
        )}

        {!loading && !error && complaints.length > 0 && (
          <>
            <section className="complaint-filters">
              <div className="filter-heading">
                <div>
                  <h2>Manage Your Complaints</h2>
                  <p>
                    Search, filter and track all your reported issues.
                  </p>
                </div>

                <span className="complaint-count">
                  {filteredComplaints.length} of {complaints.length} complaints
                </span>
              </div>

              <div className="filter-controls">
                <div className="filter-group search-group">
                  <label htmlFor="complaint-search">
                    Search Complaints
                  </label>

                  <input
                    id="complaint-search"
                    type="text"
                    placeholder="Search title, location or description..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                </div>

                <div className="filter-group">
                  <label htmlFor="status-filter">Status</label>

                  <select
                    id="status-filter"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                  >
                    <option value="All">All Statuses</option>
                    <option value="Pending">Pending</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Resolved">Resolved</option>
                  </select>
                </div>

                <div className="filter-group">
                  <label htmlFor="category-filter">Category</label>

                  <select
                    id="category-filter"
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                  >
                    <option value="All">All Categories</option>
                    {categories.map((category) => (
                      <option value={category} key={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="filter-group">
                  <label htmlFor="sort-order">Sort By</label>

                  <select
                    id="sort-order"
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                  >
                    <option value="newest">Newest First</option>
                    <option value="oldest">Oldest First</option>
                  </select>
                </div>
              </div>

              <button
                type="button"
                className="clear-filters-button"
                onClick={clearFilters}
              >
                Clear Filters
              </button>
            </section>

            {filteredComplaints.length === 0 ? (
              <div className="no-filter-results">
                <h2>No matching complaints found</h2>
                <p>
                  Try changing your search or filters to find your complaints.
                </p>

                <button
                  type="button"
                  className="report-button"
                  onClick={clearFilters}
                >
                  Clear All Filters
                </button>
              </div>
            ) : (
              <div className="complaints-list">
                {filteredComplaints.map((complaint) => {
                  const currentStep = getProgressStep(complaint.status);
                  const isPending = complaint.status === 'Pending';

                  return (
                    <div className="complaint-card" key={complaint._id}>
                      <div className="complaint-card-top">
                        <span className="complaint-category">
                          {complaint.category}
                        </span>

                        <span
                          className={`status-badge ${getStatusClass(
                            complaint.status
                          )}`}
                        >
                          {complaint.status}
                        </span>
                      </div>

                      <h2>{complaint.title}</h2>

                      <p className="complaint-description">
                        {complaint.description}
                      </p>

                      {(complaint.beforeImage ||
                        complaint.image ||
                        complaint.afterImage) && (
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns:
                              'repeat(auto-fit,minmax(180px,1fr))',
                            gap: 12,
                            margin: '14px 0'
                          }}
                        >
                          {(complaint.beforeImage || complaint.image) && (
                            <div>
                              <strong
                                style={{
                                  display: 'block',
                                  marginBottom: 6
                                }}
                              >
                                Before repair
                              </strong>

                              <img
                                src={
                                  /^https?:\/\//i.test(
                                    complaint.beforeImage || complaint.image
                                  )
                                    ? complaint.beforeImage || complaint.image
                                    : getImageUrl(
                                        complaint.beforeImage || complaint.image
                                      )
                                }
                                alt="Before repair civic issue evidence"
                                className="complaint-image"
                                style={{
                                  width: '100%',
                                  maxHeight: 230,
                                  objectFit: 'cover',
                                  borderRadius: 10
                                }}
                              />
                            </div>
                          )}

                          {complaint.afterImage && (
                            <div>
                              <strong
                                style={{
                                  display: 'block',
                                  marginBottom: 6
                                }}
                              >
                                After repair
                              </strong>

                              <img
                                src={
                                  /^https?:\/\//i.test(complaint.afterImage)
                                    ? complaint.afterImage
                                    : getImageUrl(complaint.afterImage)
                                }
                                alt="After repair evidence"
                                className="complaint-image"
                                style={{
                                  width: '100%',
                                  maxHeight: 230,
                                  objectFit: 'cover',
                                  borderRadius: 10
                                }}
                              />

                              <small>
                                Uploaded{' '}
                                {complaint.afterImageUploadedAt
                                  ? new Date(
                                      complaint.afterImageUploadedAt
                                    ).toLocaleString()
                                  : ''}
                              </small>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="complaint-details">
                        <p>
                          <strong>Location:</strong> {complaint.location}
                        </p>

                        <p>
                          <strong>Reported on:</strong>{' '}
                          {new Date(
                            complaint.createdAt
                          ).toLocaleDateString()}
                        </p>

                        {complaint.department && (
                          <p>
                            <strong>Responsible department:</strong>{' '}
                            {complaint.department}
                          </p>
                        )}

                        {complaint.assignedStaff && (
                          <p>
                            <strong>Assigned officer:</strong>{' '}
                            {complaint.assignedStaff}
                          </p>
                        )}

                        {complaint.ward && (
                          <p>
                            <strong>Ward:</strong> {complaint.ward}
                          </p>
                        )}

                        {complaint.slaDueAt && (
                          <p>
                            <strong>Target response by:</strong>{' '}
                            {new Date(
                              complaint.slaDueAt
                            ).toLocaleString()}
                          </p>
                        )}

                        {complaint.escalatedAt && (
                          <p>
                            <strong>Escalated:</strong>{' '}
                            {new Date(
                              complaint.escalatedAt
                            ).toLocaleString()}
                          </p>
                        )}

                        {complaint.latitude != null &&
                          complaint.longitude != null && (
                            <p>
                              <a
                                href={`https://www.openstreetmap.org/?mlat=${complaint.latitude}&mlon=${complaint.longitude}#map=17/${complaint.latitude}/${complaint.longitude}`}
                                target="_blank"
                                rel="noreferrer"
                                className="complaint-map-link"
                              >
                                View on Map →
                              </a>
                            </p>
                          )}
                      </div>

                      {/* Citizen edit and delete controls */}
                      <div className="citizen-complaint-actions">
                        {isPending ? (
                          <>
                            <button
                              type="button"
                              className="citizen-edit-button"
                              onClick={() => openEditForm(complaint)}
                            >
                              ✏️ Edit Complaint
                            </button>

                            <button
                              type="button"
                              className="citizen-delete-button"
                              onClick={() => handleDeleteComplaint(complaint)}
                              disabled={deletingId === complaint._id}
                            >
                              {deletingId === complaint._id
                                ? 'Deleting...'
                                : '🗑️ Delete Complaint'}
                            </button>
                          </>
                        ) : (
                          <p className="complaint-action-notice">
                            Editing and deletion are disabled because this
                            complaint is {complaint.status}.
                          </p>
                        )}
                      </div>

                      <div className="complaint-progress">
                        <h3>Complaint Progress</h3>

                        <div className="progress-steps">
                          {[
                            'Pending',
                            'In Progress',
                            'Resolved'
                          ].map((step, index) => {
                            const stepNumber = index + 1;
                            const completed = stepNumber <= currentStep;

                            return (
                              <div className="progress-step" key={step}>
                                <div
                                  className={`progress-circle ${
                                    completed ? 'completed' : ''
                                  }`}
                                >
                                  {completed ? '✓' : stepNumber}
                                </div>

                                <span
                                  className={
                                    completed ? 'step-active' : ''
                                  }
                                >
                                  {step}
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        <div className="progress-track">
                          <div
                            className="progress-fill"
                            style={{
                              width: `${((currentStep - 1) / 2) * 100}%`
                            }}
                          />
                        </div>
                      </div>

                      {complaint.afterImage && (
                        <section
                          style={{
                            marginTop: 16,
                            padding: 14,
                            borderRadius: 10,
                            background: '#f0fdfa',
                            border: '1px solid #99f6e4'
                          }}
                        >
                          <strong>Citizen resolution verification</strong>

                          <p style={{ margin: '6px 0' }}>
                            Verification status:{' '}
                            <b>
                              {complaint.verificationStatus ||
                                'Awaiting Verification'}
                            </b>
                          </p>

                          {complaint.verificationStatus !== 'Verified' && (
                            <div
                              style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                gap: 8
                              }}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  submitVerification(
                                    complaint._id,
                                    'resolved'
                                  )
                                }
                              >
                                Yes, issue is resolved
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  submitVerification(
                                    complaint._id,
                                    'still_exists'
                                  )
                                }
                              >
                                No, issue still exists
                              </button>
                            </div>
                          )}

                          <small>
                            Only the original reporter or a citizen who
                            supported this complaint can verify it.
                          </small>
                        </section>
                      )}

                      {complaint.lifecycleHistory?.length > 0 && (
                        <section style={{ marginTop: 14 }}>
                          <strong>Transparent complaint history</strong>

                          <ol style={{ paddingLeft: 20 }}>
                            {[...complaint.lifecycleHistory]
                              .sort(
                                (a, b) =>
                                  new Date(a.createdAt) -
                                  new Date(b.createdAt)
                              )
                              .map((event, index) => (
                                <li
                                  key={
                                    event._id ||
                                    `${event.event}-${index}`
                                  }
                                  style={{
                                    margin: '7px 0',
                                    fontSize: 13
                                  }}
                                >
                                  <b>{event.event}</b> — {event.details}
                                  <br />
                                  <small>
                                    {event.createdAt
                                      ? new Date(
                                          event.createdAt
                                        ).toLocaleString()
                                      : ''}
                                  </small>
                                </li>
                              ))}
                          </ol>
                        </section>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      {/* EDIT COMPLAINT MODAL */}
      {editingComplaint && (
        <div
          className="complaint-edit-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeEditForm();
            }
          }}
        >
          <div
            className="complaint-edit-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-complaint-heading"
          >
            <div className="complaint-edit-heading">
              <div>
                <p className="section-label">UPDATE YOUR REPORT</p>
                <h2 id="edit-complaint-heading">
                  Edit Complaint
                </h2>
                <p>
                  You can edit this complaint while its status is Pending.
                </p>
              </div>

              <button
                type="button"
                className="edit-modal-close"
                onClick={closeEditForm}
                disabled={editLoading}
                aria-label="Close edit form"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleEditSubmit}>
              <div className="edit-form-group">
                <label htmlFor="edit-title">Complaint Title *</label>
                <input
                  id="edit-title"
                  name="title"
                  type="text"
                  maxLength="120"
                  value={editForm.title}
                  onChange={handleEditChange}
                  required
                />
              </div>

              <div className="edit-form-group">
                <label htmlFor="edit-category">Category *</label>
                <select
                  id="edit-category"
                  name="category"
                  value={editForm.category}
                  onChange={handleEditChange}
                  required
                >
                  {categories.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </div>

              <div className="edit-form-group">
                <label htmlFor="edit-description">
                  Description *
                </label>
                <textarea
                  id="edit-description"
                  name="description"
                  rows="4"
                  maxLength="3000"
                  value={editForm.description}
                  onChange={handleEditChange}
                  required
                />
              </div>

              <div className="edit-form-group">
                <label htmlFor="edit-location">Location *</label>
                <input
                  id="edit-location"
                  name="location"
                  type="text"
                  maxLength="250"
                  value={editForm.location}
                  onChange={handleEditChange}
                  required
                />
              </div>

              <div className="edit-form-grid">
                <div className="edit-form-group">
                  <label htmlFor="edit-latitude">Latitude</label>
                  <input
                    id="edit-latitude"
                    name="latitude"
                    type="number"
                    step="any"
                    value={editForm.latitude}
                    onChange={handleEditChange}
                    placeholder="Latitude"
                  />
                </div>

                <div className="edit-form-group">
                  <label htmlFor="edit-longitude">Longitude</label>
                  <input
                    id="edit-longitude"
                    name="longitude"
                    type="number"
                    step="any"
                    value={editForm.longitude}
                    onChange={handleEditChange}
                    placeholder="Longitude"
                  />
                </div>
              </div>

              <div className="edit-form-grid">
                <div className="edit-form-group">
                  <label htmlFor="edit-severity">
                    Severity Level
                  </label>
                  <select
                    id="edit-severity"
                    name="severityLevel"
                    value={editForm.severityLevel}
                    onChange={handleEditChange}
                  >
                    <option value="Low">Low</option>
                    <option value="Moderate">Moderate</option>
                    <option value="High">High</option>
                    <option value="Critical">Critical</option>
                  </select>
                </div>

                <div className="edit-form-group">
                  <label htmlFor="edit-affected">
                    Estimated People Affected
                  </label>
                  <input
                    id="edit-affected"
                    name="affectedPeopleEstimate"
                    type="number"
                    min="1"
                    max="100000"
                    value={editForm.affectedPeopleEstimate}
                    onChange={handleEditChange}
                  />
                </div>
              </div>

              <div className="edit-form-group">
                <label htmlFor="edit-image">
                  Replace Before-Repair Photo (Optional)
                </label>
                <input
                  id="edit-image"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) =>
                    setEditImage(event.target.files?.[0] || null)
                  }
                />
                <small>
                  Leave this empty to keep your existing photo.
                </small>

                {editImage && (
                  <p className="selected-edit-image">
                    Selected: {editImage.name}
                  </p>
                )}
              </div>

              {editError && (
                <p className="edit-form-error">{editError}</p>
              )}

              <div className="edit-form-actions">
                <button
                  type="button"
                  className="edit-cancel-button"
                  onClick={closeEditForm}
                  disabled={editLoading}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="edit-save-button"
                  disabled={editLoading}
                >
                  {editLoading ? 'Saving Changes...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default MyComplaints;
