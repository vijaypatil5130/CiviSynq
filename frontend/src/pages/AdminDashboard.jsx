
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
        headers: { Authorization: `Bearer ${token}` }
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

  const deleteComplaint = async (complaintId) => {
    const confirmed = window.confirm(
      'Are you sure you want to permanently delete this complaint? This action cannot be undone.'
    );

    if (!confirmed) return;

    try {
      setDeletingId(complaintId);

      const response = await fetch(`${API_URL}/complaints/${complaintId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to delete complaint.');
      }

      setComplaints((previous) =>
        previous.filter((item) => item._id !== complaintId)
      );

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
            ? { ...complaint, status: data.complaint?.status || status }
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
      ...new Set(complaints.map((item) => item.category).filter(Boolean))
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
      <header className="admin-header">
        <Link to="/admin-dashboard" className="admin-brand">
          Civi<span>Synq</span>
          <small>ADMIN PORTAL</small>
        </Link>

        <div className="admin-header-actions">
          <div className="notification-badge">
            <span>Pending</span>
            <strong>{pendingCount}</strong>
          </div>

          <button className="admin-logout" onClick={handleLogout}>
            <span>↪</span> Logout
          </button>
        </div>
      </header>

      <main className="admin-container">
        <section className="admin-welcome">
          <div className="admin-welcome-content">
            <p className="admin-eyebrow">CIVISYNQ • ADMIN CONTROL CENTRE</p>
            <h1>Admin Dashboard</h1>
            <p>Monitor civic issues, coordinate action and build a better city.</p>
            <div className="admin-welcome-tags">
              <span>⌖ Hubballi-Dharwad</span>
              <span>● Civic Operations</span>
            </div>
          </div>

          <button
            className="admin-refresh"
            onClick={() => fetchComplaints(true)}
            disabled={refreshing}
          >
            {refreshing ? 'Refreshing...' : '↻ Refresh Data'}
          </button>
        </section>

        <section className="admin-stats">
          <div className="admin-stat total-stat civisynq-total">
            <div className="admin-stat-top">
              <span>Total Complaints</span>
              <span className="admin-stat-icon">▤</span>
            </div>
            <h2>{complaints.length}</h2>
            <p>All reported civic issues</p>
          </div>

          <div className="admin-stat pending-stat civisynq-pending">
            <div className="admin-stat-top">
              <span>Pending</span>
              <span className="admin-stat-icon">◷</span>
            </div>
            <h2>{pendingCount}</h2>
            <p>Awaiting attention</p>
          </div>

          <div className="admin-stat progress-stat civisynq-progress">
            <div className="admin-stat-top">
              <span>In Progress</span>
              <span className="admin-stat-icon">⚙</span>
            </div>
            <h2>{progressCount}</h2>
            <p>Currently being handled</p>
          </div>

          <div className="admin-stat resolved-stat civisynq-resolved">
            <div className="admin-stat-top">
              <span>Resolved</span>
              <span className="admin-stat-icon">✓</span>
            </div>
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

          {loading && <p className="admin-message">Loading complaint locations...</p>}
        </section>

        <section className="admin-intelligence-section">
          <CivicIntelligencePanel />
        </section>

        <section className="admin-complaints admin-insights-section">
          <div className="admin-section-heading">
            <div>
              <p className="admin-eyebrow">CIVISYNQ INTELLIGENCE</p>
              <h2>Duplicate Review & Civic Memory</h2>
              <p>Review possible duplicate reports and identify recurring civic issues.</p>
            </div>
          </div>

          <div className="admin-insights-grid">
            <div className="admin-insight-card">
              <div className="admin-insight-heading">
                <span className="admin-insight-icon">⧉</span>
                <div>
                  <h3>Possible Duplicates</h3>
                  <span>{duplicateQueue.length} awaiting review</span>
                </div>
              </div>

              {duplicateQueue.length === 0 && (
                <div className="admin-inline-empty">
                  <span>✓</span>
                  <p>No reports waiting for duplicate review.</p>
                </div>
              )}

              {duplicateQueue.map((item) => (
                <div className="admin-duplicate-item" key={item._id}>
                  <strong>{item.title}</strong>
                  <p>{item.category} · {item.location}</p>

                  <label htmlFor={`master-${item._id}`}>
                    Merge into canonical complaint
                  </label>

                  <select id={`master-${item._id}`} defaultValue="">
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

                  <div className="admin-inline-actions">
                    <button
                      type="button"
                      className="admin-merge-button"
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
                      className="admin-reject-button"
                      onClick={() => reviewDuplicate(item._id, null, 'reject')}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="admin-insight-card">
              <div className="admin-insight-heading">
                <span className="admin-insight-icon">⌖</span>
                <div>
                  <h3>Recurring Issue Locations</h3>
                  <span>{recurringIssues.length} locations identified</span>
                </div>
              </div>

              <p className="admin-insight-description">
                Civic Memory groups reports with the same category and location text.
                Check report history before arranging an inspection.
              </p>

              {recurringIssues.length === 0 && (
                <div className="admin-inline-empty">
                  <span>⌖</span>
                  <p>No repeated locations identified yet.</p>
                </div>
              )}

              {recurringIssues.map((item, index) => (
                <div
                  className="admin-recurring-item"
                  key={`${item.category}-${item.location}-${index}`}
                >
                  <strong>{item.category} — {item.location}</strong>
                  <p>
                    {item.reports.length} reports · Latest status: {item.latestStatus}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="admin-complaints admin-asset-section">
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
            <div className="admin-message">Calculating asset health indicators...</div>
          ) : assetHealth.length === 0 ? (
            <div className="admin-empty">
              <h3>Not enough complaint data yet</h3>
              <p>
                As reports accumulate, CiviSynq will identify locations
                that may need inspection.
              </p>
            </div>
          ) : (
            <div className="admin-asset-grid">
              {assetHealth.map((asset) => {
                const riskColor =
                  asset.riskLevel === 'Critical'
                    ? '#b91c1c'
                    : asset.riskLevel === 'Needs Attention'
                      ? '#b45309'
                      : '#15803d';

                return (
                  <article className="admin-asset-card" key={asset.key}>
                    <div className="admin-asset-top">
                      <span
                        className="admin-risk-badge"
                        style={{
                          color: riskColor,
                          background: `${riskColor}15`
                        }}
                      >
                        {asset.riskLevel}
                      </span>

                      <strong style={{ color: riskColor }}>
                        {asset.healthScore}
                        <small>/100</small>
                      </strong>
                    </div>

                    <h3>{asset.category}</h3>
                    <p className="admin-asset-location">{asset.location}</p>

                    <div className="admin-health-track">
                      <div
                        className="admin-health-fill"
                        style={{
                          width: `${asset.healthScore}%`,
                          background: riskColor
                        }}
                      />
                    </div>

                    <div className="admin-asset-metrics">
                      <span><strong>{asset.totalReports}</strong> reports</span>
                      <span><strong>{asset.unresolvedReports}</strong> unresolved</span>
                      <span><strong>{asset.recurringReports}</strong> repeat reports</span>
                      <span><strong>{asset.oldestUnresolvedDays}</strong> days oldest open</span>
                    </div>

                    <div className="admin-recommendation">
                      <strong>Suggested action</strong>
                      <p>{asset.recommendation}</p>
                    </div>

                    <p className="admin-risk-note">
                      Risk estimate based on complaint volume, category,
                      repeat reports and unresolved age.
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="admin-complaints admin-management-section">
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
            <div className="admin-search-wrap">
              <span>⌕</span>
              <input
                type="text"
                placeholder="Search title, location, citizen or email..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
              />
            </div>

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
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
          </div>

          {loading && <p className="admin-message">Loading complaints...</p>}

          {error && (
            <div className="admin-error">
              <p>{error}</p>
              <button onClick={() => fetchComplaints(true)}>Try Again</button>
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
              <article className="admin-complaint-card" key={complaint._id}>
                <div className="admin-card-top">
                  <span className="admin-category">{complaint.category}</span>
                  <span className={`admin-status-badge ${complaint.status.toLowerCase().replace(' ', '-')}`}>
                    {complaint.status}
                  </span>
                </div>

                <h3>{complaint.title}</h3>
                <p className="admin-description">{complaint.description}</p>

                {(complaint.beforeImage || complaint.image || complaint.afterImage) && (
                  <div className="admin-evidence-grid">
                    {(complaint.beforeImage || complaint.image) && (
                      <div className="admin-evidence-item">
                        <small>Before repair</small>
                        <img
                          className="admin-complaint-image"
                          src={getImageUrl(complaint.beforeImage || complaint.image)}
                          alt="Before repair evidence"
                        />
                      </div>
                    )}

                    {complaint.afterImage && (
                      <div className="admin-evidence-item">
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
                  <p><strong>Location:</strong> {complaint.location}</p>
                  <p><strong>Reported by:</strong> {complaint.reportedBy?.fullName || 'Unknown'}</p>
                  <p><strong>Email:</strong> {complaint.reportedBy?.email || 'Not available'}</p>
                  <p><strong>Date:</strong> {new Date(complaint.createdAt).toLocaleString()}</p>
                </div>

                {complaint.latitude != null && complaint.longitude != null && (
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
                      <option value="Resolved" disabled={!complaint.afterImage}>
                        Resolved (requires after photo)
                      </option>
                    </select>

                    {updatingId === complaint._id && (
                      <small>Saving status...</small>
                    )}
                  </div>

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

        <footer className="admin-footer">
          <p>© {new Date().getFullYear()} CiviSynq · Smart Civic Issue Management</p>
          <span>Making Hubballi-Dharwad better, together.</span>
        </footer>
      </main>
    </div>
  );
}

export default AdminDashboard;
