
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import AdminComplaintMap from '../components/AdminComplaintMap';
import CivicIntelligencePanel from '../components/CivicIntelligencePanel';
import AdminComplaintActions from '../components/AdminComplaintActions';
import { API_URL, getImageUrl } from '../config/api';
import './AdminDashboard.css';

function AdminDashboard() {
  const navigate = useNavigate();

  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [updatingId, setUpdatingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [duplicateQueue, setDuplicateQueue] = useState([]);
  const [recurringIssues, setRecurringIssues] = useState([]);
  const [assetHealth, setAssetHealth] = useState([]);
  const [assetHealthLoading, setAssetHealthLoading] = useState(true);

  const token = localStorage.getItem('token');
  const user = JSON.parse(localStorage.getItem('user') || 'null');

  const fetchComplaints = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    else setLoading(true);

    setError('');

    try {
      const response = await fetch(`${API_URL}/admin/all`, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to load complaints');
      }

      setComplaints(data.complaints || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token || user?.role !== 'admin') {
      navigate('/login');
      return;
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchComplaints();

    const loadCivicInsights = async () => {
      try {
        const headers = { Authorization: `Bearer ${token}` };

        const [
          duplicateResponse,
          memoryResponse,
          healthResponse
        ] = await Promise.all([
          fetch(`${API_URL}/admin/duplicate-reviews`, { headers }),
          fetch(`${API_URL}/admin/civic-memory`, { headers }),
          fetch(`${API_URL}/admin/asset-health`, { headers })
        ]);

        const duplicateData = await duplicateResponse.json();
        const memoryData = await memoryResponse.json();
        const healthData = await healthResponse.json();

        if (duplicateResponse.ok) {
          setDuplicateQueue(duplicateData.complaints || []);
        }

        if (memoryResponse.ok) {
          setRecurringIssues(memoryData.recurringIssues || []);
        }

        if (healthResponse.ok) {
          setAssetHealth(healthData.assets || []);
        } else {
          console.error(healthData.message || 'Unable to load asset health.');
        }
      } catch (error) {
        console.error('Civic insights load failed:', error);
      } finally {
        setAssetHealthLoading(false);
      }
    };

    loadCivicInsights();
  }, [navigate, token, user?.role, fetchComplaints]);

  const reviewDuplicate = async (complaintId, masterComplaintId, action) => {
    try {
      const response = await fetch(
        `${API_URL}/admin/${complaintId}/${action === 'merge' ? 'merge-duplicate' : 'reject-duplicate'}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ masterComplaintId })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Review action failed.');
      }

      setDuplicateQueue((items) =>
        items.filter((item) => item._id !== complaintId)
      );

      fetchComplaints(true);
      alert(data.message);
    } catch (error) {
      alert(error.message);
    }
  };

  // ADMIN CAN DELETE ANY COMPLAINT, REGARDLESS OF STATUS.
  const deleteComplaint = async (complaintId) => {
    const confirmed = window.confirm(
      'Are you sure you want to permanently delete this complaint? This action cannot be undone.'
    );

    if (!confirmed) return;

    try {
      setDeletingId(complaintId);

      const response = await fetch(
        `${API_URL}/complaints/${complaintId}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to delete complaint.');
      }

      // Remove the deleted complaint from the dashboard immediately.
      setComplaints((previous) =>
        previous.filter((item) => item._id !== complaintId)
      );

      // Also remove it from the duplicate review queue, if present.
      setDuplicateQueue((previous) =>
        previous.filter((item) => item._id !== complaintId)
      );

      alert(data.message || 'Complaint deleted successfully.');
    } catch (err) {
      alert(err.message);
    } finally {
      setDeletingId(null);
    }
  };

  const updateStatus = async (complaintId, status) => {
    try {
      setUpdatingId(complaintId);

      const response = await fetch(
        `${API_URL}/admin/${complaintId}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ status })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to update status');
      }

      setComplaints((previous) =>
        previous.map((complaint) =>
          complaint._id === complaintId
            ? {
                ...complaint,
                status: data.complaint?.status || status
              }
            : complaint
        )
      );
    } catch (err) {
      alert(err.message);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleComplaintUpdated = (updatedComplaint) => {
    if (!updatedComplaint?._id) return;

    setComplaints((previous) =>
      previous.map((item) =>
        item._id === updatedComplaint._id
          ? { ...item, ...updatedComplaint }
          : item
      )
    );
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    navigate('/login');
  };

  const pendingCount = complaints.filter(
    (item) => item.status === 'Pending'
  ).length;

  const progressCount = complaints.filter(
    (item) => item.status === 'In Progress'
  ).length;

  const resolvedCount = complaints.filter(
    (item) => item.status === 'Resolved'
  ).length;

  const categories = useMemo(() => {
    return [
      ...new Set(
        complaints.map((item) => item.category).filter(Boolean)
      )
    ].sort();
  }, [complaints]);

  const filteredComplaints = useMemo(() => {
    const search = searchTerm.toLowerCase().trim();

    return complaints.filter((complaint) => {
      const matchesStatus =
        statusFilter === 'All' || complaint.status === statusFilter;

      const matchesCategory =
        categoryFilter === 'All' || complaint.category === categoryFilter;

      const matchesSearch =
        !search ||
        complaint.title?.toLowerCase().includes(search) ||
        complaint.category?.toLowerCase().includes(search) ||
        complaint.location?.toLowerCase().includes(search) ||
        complaint.description?.toLowerCase().includes(search) ||
        complaint.reportedBy?.fullName?.toLowerCase().includes(search) ||
        complaint.reportedBy?.email?.toLowerCase().includes(search);

      return matchesStatus && matchesCategory && matchesSearch;
    });
  }, [complaints, statusFilter, categoryFilter, searchTerm]);

  return (
    <div className="admin-page">

      <style>{`
        .admin-page .admin-stats .admin-stat.civisynq-total {
          background: #164e63 !important;
          border: none !important;
        }

        .admin-page .admin-stats .admin-stat.civisynq-pending {
          background: #c2410c !important;
          border: none !important;
        }

        .admin-page .admin-stats .admin-stat.civisynq-progress {
          background: #1d4ed8 !important;
          border: none !important;
        }

        .admin-page .admin-stats .admin-stat.civisynq-resolved {
          background: #15803d !important;
          border: none !important;
        }

        .admin-page .admin-stats .admin-stat.civisynq-total span,
        .admin-page .admin-stats .admin-stat.civisynq-total h2,
        .admin-page .admin-stats .admin-stat.civisynq-total p,
        .admin-page .admin-stats .admin-stat.civisynq-pending span,
        .admin-page .admin-stats .admin-stat.civisynq-pending h2,
        .admin-page .admin-stats .admin-stat.civisynq-pending p,
        .admin-page .admin-stats .admin-stat.civisynq-progress span,
        .admin-page .admin-stats .admin-stat.civisynq-progress h2,
        .admin-page .admin-stats .admin-stat.civisynq-progress p,
        .admin-page .admin-stats .admin-stat.civisynq-resolved span,
        .admin-page .admin-stats .admin-stat.civisynq-resolved h2,
        .admin-page .admin-stats .admin-stat.civisynq-resolved p {
          color: #ffffff !important;
          opacity: 1 !important;
        }

        .admin-delete-button {
          padding: 11px 17px;
          border: none;
          border-radius: 8px;
          background: #fee2e2;
          color: #b91c1c;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.2s ease;
        }

        .admin-delete-button:hover {
          background: #fecaca;
        }

        .admin-delete-button:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
      `}</style>

      <header className="admin-header">
        <Link to="/admin-dashboard" className="admin-brand">
          Civi<span>Synq</span>
          <small>ADMIN</small>
        </Link>

        <div className="admin-header-actions">
          <div className="notification-badge">
            <span>Pending</span>
            <strong>{pendingCount}</strong>
          </div>

          <button className="admin-logout" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </header>

      <main className="admin-container">
        <section className="admin-welcome">
          <div>
            <p className="admin-eyebrow">ADMIN CONTROL PANEL</p>
            <h1>Admin Dashboard</h1>
            <p>Manage, monitor and resolve citizen complaints.</p>
          </div>

          <button
            className="admin-refresh"
            onClick={() => fetchComplaints(true)}
            disabled={refreshing}
          >
            {refreshing ? 'Refreshing...' : '↻ Refresh'}
          </button>
        </section>

        <section className="admin-stats">
          <div className="admin-stat total-stat civisynq-total">
            <span>Total Complaints</span>
            <h2>{complaints.length}</h2>
            <p>All reported issues</p>
          </div>

          <div className="admin-stat pending-stat civisynq-pending">
            <span>Pending</span>
            <h2>{pendingCount}</h2>
            <p>Awaiting attention</p>
          </div>

          <div className="admin-stat progress-stat civisynq-progress">
            <span>In Progress</span>
            <h2>{progressCount}</h2>
            <p>Currently being handled</p>
          </div>

          <div className="admin-stat resolved-stat civisynq-resolved">
            <span>Resolved</span>
            <h2>{resolvedCount}</h2>
            <p>Successfully completed</p>
          </div>
        </section>

        {pendingCount > 0 && (
          <div className="admin-alert">
            <span className="alert-icon">!</span>
            <div>
              <strong>Pending complaints need attention</strong>
              <p>
                There {pendingCount === 1 ? 'is' : 'are'} {pendingCount} pending
                {pendingCount === 1 ? ' complaint' : ' complaints'} awaiting review.
              </p>
            </div>
          </div>
        )}

        <section className="admin-map-section">
          <div className="admin-section-heading">
            <div>
              <p className="admin-eyebrow">LOCATION OVERVIEW</p>
              <h2>Complaint Locations</h2>
              <p>Explore reported civic issues across Hubballi-Dharwad.</p>
            </div>
          </div>

          {!loading && !error && (
            <div className="admin-map-container">
              <AdminComplaintMap complaints={complaints} />
            </div>
          )}

          {loading && <p>Loading complaint locations...</p>}
        </section>

        <CivicIntelligencePanel />

        <section className="admin-complaints" style={{ marginBottom: 24 }}>
          <div className="admin-section-heading">
            <div>
              <p className="admin-eyebrow">CIVISYNQ INTELLIGENCE</p>
              <h2>Duplicate Review & Civic Memory</h2>
              <p>Review possible duplicate reports and identify locations with recurring civic issues.</p>
            </div>
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))',
            gap: 16
          }}>
            <div style={{
              border: '1px solid #dbe3ee',
              borderRadius: 12,
              padding: 16
            }}>
              <h3>Possible Duplicates ({duplicateQueue.length})</h3>

              {duplicateQueue.length === 0 && (
                <p>No reports waiting for duplicate review.</p>
              )}

              {duplicateQueue.map((item) => (
                <div key={item._id} style={{
                  borderTop: '1px solid #e2e8f0',
                  padding: '12px 0'
                }}>
                  <strong>{item.title}</strong>
                  <p>{item.category} · {item.location}</p>

                  <label style={{ display: 'block', marginBottom: 5 }}>
                    Merge into canonical complaint
                  </label>

                  <select
                    id={`master-${item._id}`}
                    defaultValue=""
                    style={{ width: '100%', padding: 8 }}
                  >
                    <option value="">Choose matching complaint</option>
                    {complaints
                      .filter((candidate) =>
                        candidate._id !== item._id &&
                        candidate.category === item.category &&
                        !candidate.duplicateOf
                      )
                      .map((candidate) => (
                        <option key={candidate._id} value={candidate._id}>
                          {candidate.title} — {candidate.location}
                        </option>
                      ))}
                  </select>

                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button
                      type="button"
                      onClick={() => {
                        const selected = document.getElementById(
                          `master-${item._id}`
                        )?.value;

                        if (!selected) {
                          return alert('Select the original complaint first.');
                        }

                        reviewDuplicate(item._id, selected, 'merge');
                      }}
                    >
                      Confirm & Link
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        reviewDuplicate(item._id, null, 'reject')
                      }
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div style={{
              border: '1px solid #dbe3ee',
              borderRadius: 12,
              padding: 16
            }}>
              <h3>Recurring Issue Locations ({recurringIssues.length})</h3>
              <p style={{ fontSize: 13 }}>
                Civic Memory groups reports with the same category and location text.
                Check the report history before arranging an inspection.
              </p>

              {recurringIssues.length === 0 && (
                <p>No repeated locations identified yet.</p>
              )}

              {recurringIssues.map((item, index) => (
                <div
                  key={`${item.category}-${item.location}-${index}`}
                  style={{
                    borderTop: '1px solid #e2e8f0',
                    padding: '10px 0'
                  }}
                >
                  <strong>{item.category} — {item.location}</strong>
                  <p>
                    {item.reports.length} reports · latest status: {item.latestStatus}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="admin-complaints" style={{ marginBottom: 24 }}>
          <div className="admin-section-heading">
            <div>
              <p className="admin-eyebrow">PROACTIVE CIVIC INTELLIGENCE</p>
              <h2>Public Asset Health Monitor</h2>
              <p>
                Location-based risk estimates from complaint history.
                These are indicators for inspection, not physical asset inspections.
              </p>
            </div>
          </div>

          {assetHealthLoading ? (
            <p>Calculating asset health indicators...</p>
          ) : assetHealth.length === 0 ? (
            <div className="admin-empty">
              <h3>Not enough complaint data yet</h3>
              <p>
                As reports accumulate, CiviSynq will identify locations
                that may need inspection.
              </p>
            </div>
          ) : (
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))',
              gap: 16
            }}>
              {assetHealth.map((asset) => {
                const riskColor =
                  asset.riskLevel === 'Critical'
                    ? '#b91c1c'
                    : asset.riskLevel === 'Needs Attention'
                      ? '#b45309'
                      : '#15803d';

                return (
                  <article
                    key={asset.key}
                    style={{
                      border: '1px solid #dbe3ee',
                      borderRadius: 14,
                      padding: 18,
                      background: '#fff'
                    }}
                  >
                    <div style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                      alignItems: 'center'
                    }}>
                      <span style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: riskColor,
                        background: `${riskColor}15`,
                        borderRadius: 20,
                        padding: '6px 10px'
                      }}>
                        {asset.riskLevel}
                      </span>

                      <strong style={{ fontSize: 25, color: riskColor }}>
                        {asset.healthScore}
                        <small style={{ fontSize: 12 }}>/100</small>
                      </strong>
                    </div>

                    <h3 style={{ margin: '14px 0 5px' }}>
                      {asset.category}
                    </h3>

                    <p style={{ margin: '0 0 12px', color: '#475569' }}>
                      {asset.location}
                    </p>

                    <div style={{
                      height: 9,
                      background: '#e2e8f0',
                      borderRadius: 10,
                      overflow: 'hidden'
                    }}>
                      <div style={{
                        height: '100%',
                        width: `${asset.healthScore}%`,
                        background: riskColor,
                        borderRadius: 10
                      }} />
                    </div>

                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 8,
                      marginTop: 14,
                      fontSize: 13
                    }}>
                      <span><strong>{asset.totalReports}</strong> reports</span>
                      <span><strong>{asset.unresolvedReports}</strong> unresolved</span>
                      <span><strong>{asset.recurringReports}</strong> repeat reports</span>
                      <span><strong>{asset.oldestUnresolvedDays}</strong> days oldest open</span>
                    </div>

                    <p style={{
                      margin: '14px 0 0',
                      fontSize: 13,
                      color: '#334155'
                    }}>
                      <strong>Suggested action:</strong> {asset.recommendation}
                    </p>

                    <p style={{
                      margin: '8px 0 0',
                      fontSize: 11,
                      color: '#64748b'
                    }}>
                      Risk estimate based on complaint volume, category,
                      repeat reports and unresolved age.
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="admin-complaints">
          <div className="admin-section-heading">
            <div>
              <p className="admin-eyebrow">COMPLAINT MANAGEMENT</p>
              <h2>All Citizen Complaints</h2>
              <p>Search, filter, update or delete reported civic issues.</p>
            </div>

            <span className="results-count">
              {filteredComplaints.length} Results
            </span>
          </div>

          <div className="admin-filters">
            <input
              type="text"
              placeholder="Search title, location, citizen or email..."
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />

            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="All">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="In Progress">In Progress</option>
              <option value="Resolved">Resolved</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
            >
              <option value="All">All Categories</option>
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </div>

          {loading && (
            <p className="admin-message">Loading complaints...</p>
          )}

          {error && (
            <div className="admin-error">
              <p>{error}</p>
              <button onClick={() => fetchComplaints(true)}>
                Try Again
              </button>
            </div>
          )}

          {!loading && !error && complaints.length === 0 && (
            <div className="admin-empty">
              <h3>No complaints yet</h3>
              <p>Citizen complaints will appear here when submitted.</p>
            </div>
          )}

          {!loading && !error &&
            complaints.length > 0 &&
            filteredComplaints.length === 0 && (
              <div className="admin-empty">
                <h3>No matching complaints found</h3>
                <p>Try changing your search or filters.</p>
                <button
                  onClick={() => {
                    setSearchTerm('');
                    setStatusFilter('All');
                    setCategoryFilter('All');
                  }}
                >
                  Clear Filters
                </button>
              </div>
            )}

          <div className="admin-complaint-list">
            {!loading && !error && filteredComplaints.map((complaint) => (
              <article
                className="admin-complaint-card"
                key={complaint._id}
              >
                <div className="admin-card-top">
                  <span className="admin-category">
                    {complaint.category}
                  </span>

                  <span className={`admin-status-badge ${complaint.status.toLowerCase().replace(' ', '-')}`}>
                    {complaint.status}
                  </span>
                </div>

                <h3>{complaint.title}</h3>

                <p className="admin-description">
                  {complaint.description}
                </p>

                {(complaint.beforeImage || complaint.image || complaint.afterImage) && (
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))',
                    gap: 10
                  }}>
                    {(complaint.beforeImage || complaint.image) && (
                      <div>
                        <small>Before repair</small>
                        <img
                          className="admin-complaint-image"
                          src={getImageUrl(complaint.beforeImage || complaint.image)}
                          alt="Before repair evidence"
                        />
                      </div>
                    )}

                    {complaint.afterImage && (
                      <div>
                        <small>After repair</small>
                        <img
                          className="admin-complaint-image"
                          src={getImageUrl(complaint.afterImage)}
                          alt="After repair evidence"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="admin-complaint-details">
                  <p>
                    <strong>Location:</strong> {complaint.location}
                  </p>

                  <p>
                    <strong>Reported by:</strong>{' '}
                    {complaint.reportedBy?.fullName || 'Unknown'}
                  </p>

                  <p>
                    <strong>Email:</strong>{' '}
                    {complaint.reportedBy?.email || 'Not available'}
                  </p>

                  <p>
                    <strong>Date:</strong>{' '}
                    {new Date(complaint.createdAt).toLocaleString()}
                  </p>
                </div>

                {complaint.latitude != null &&
                  complaint.longitude != null && (
                    <a
                      className="admin-map-link"
                      href={`https://www.openstreetmap.org/?mlat=${complaint.latitude}&mlon=${complaint.longitude}#map=17/${complaint.latitude}/${complaint.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View Location on Map →
                    </a>
                  )}

                <AdminComplaintActions
                  complaint={complaint}
                  onUpdated={handleComplaintUpdated}
                />

                <div className="admin-card-actions">
                  <Link
                    to={`/complaint-details/${complaint._id}`}
                    className="admin-details-button"
                  >
                    View Details
                  </Link>

                  <div className="admin-status-control">
                    <label htmlFor={`status-${complaint._id}`}>
                      Update Status
                    </label>

                    <select
                      id={`status-${complaint._id}`}
                      value={complaint.status}
                      disabled={updatingId === complaint._id}
                      onChange={(event) =>
                        updateStatus(complaint._id, event.target.value)
                      }
                    >
                      <option value="Pending">Pending</option>
                      <option value="In Progress">In Progress</option>
                      <option
                        value="Resolved"
                        disabled={!complaint.afterImage}
                      >
                        Resolved (requires after photo)
                      </option>
                    </select>

                    {updatingId === complaint._id && (
                      <small>Saving status...</small>
                    )}
                  </div>

                  {/* ADMIN DELETE BUTTON */}
                  <button
                    type="button"
                    className="admin-delete-button"
                    onClick={() => deleteComplaint(complaint._id)}
                    disabled={deletingId === complaint._id}
                  >
                    {deletingId === complaint._id
                      ? 'Deleting...'
                      : '🗑 Delete Complaint'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

export default AdminDashboard;
