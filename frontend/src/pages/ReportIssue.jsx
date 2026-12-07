
import { useCallback, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import LocationPicker from '../components/LocationPicker';
import { API_URL } from '../config/api';
import './ReportIssue.css';

function ReportIssue() {
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    title: '',
    category: '',
    description: '',
    location: '',
    severityLevel: 'Moderate',
    affectedPeopleEstimate: '1'
  });

  const [image, setImage] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [selectedLocation, setSelectedLocation] = useState(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [matches, setMatches] = useState([]);
  const [checkNote, setCheckNote] = useState('');
  const [voiceLanguage, setVoiceLanguage] = useState('en-IN');
  const [listening, setListening] = useState(false);

  const recognitionRef = useRef(null);

  const token = () => localStorage.getItem('token');

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    setMatches([]);
  };

  const handleAddressChange = useCallback((location) => {
    setFormData(current => ({ ...current, location }));
    setSelectedLocation(null);
  }, []);

  const handleLocationSelect = useCallback((coordinates) => {
    setSelectedLocation({
      lat: coordinates.lat,
      lng: coordinates.lng
    });

    if (coordinates.address) {
      setFormData(current => current.location === coordinates.address
        ? current
        : { ...current, location: coordinates.address });
    }
  }, []);

  const handleImageChange = (e) => {
    const file = e.target.files[0];

    setImage(null);
    setImagePreview('');

    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setMessage('Please select a JPG, PNG or WEBP image.');
      e.target.value = '';
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setMessage('Image size must be less than 5 MB.');
      e.target.value = '';
      return;
    }

    setMessage('');
    setImage(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const toggleVoiceInput = () => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setMessage('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const recognition = new SpeechRecognition();

    recognition.lang = voiceLanguage;
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onstart = () => setListening(true);

    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
    };

    recognition.onerror = () => {
      setListening(false);
      setMessage('Voice input could not be captured. Check microphone permission and try again.');
    };

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';

      setFormData(current => ({
        ...current,
        description: `${current.description}${current.description ? ' ' : ''}${transcript}`.trim()
      }));
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  const checkSimilarComplaints = async () => {
    setMessage('');
    setMatches([]);
    setCheckNote('');

    if (!formData.title.trim() || !formData.category || !formData.location.trim()) {
      setMessage('Enter the issue title, category and location before checking.');
      return;
    }

    if (!token()) {
      navigate('/login');
      return;
    }

    setChecking(true);

    try {
      const response = await fetch(`${API_URL}/complaints/check-duplicates`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token()}`
        },
        body: JSON.stringify({
          title: formData.title,
          category: formData.category,
          description: formData.description,
          location: formData.location,
          latitude: selectedLocation?.lat,
          longitude: selectedLocation?.lng
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Could not check similar complaints.');
      }

      setMatches(data.matches || []);
      setCheckNote(data.note || '');

      if (!data.matches?.length) {
        setMessage('No likely similar reports found. You can submit your issue.');
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      setChecking(false);
    }
  };

  const supportExisting = async (complaintId) => {
    try {
      const response = await fetch(`${API_URL}/complaints/${complaintId}/support`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token()}`
        }
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to support this report.');
      }

      setMessage('You have added your support to the existing complaint.');

      setMatches(current =>
        current.filter(item => item._id !== complaintId)
      );
    } catch (error) {
      setMessage(error.message);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage('');

    if (!token()) {
      navigate('/login');
      return;
    }

    if (!selectedLocation) {
      setMessage('Select a location from the suggestions or click the map before submitting.');
      return;
    }

    setLoading(true);

    try {
      const complaintData = new FormData();

      Object.entries(formData).forEach(([key, value]) => {
        complaintData.append(key, value);
      });

      complaintData.append('latitude', selectedLocation.lat);
      complaintData.append('longitude', selectedLocation.lng);

      if (image) {
        complaintData.append('image', image);
      }

      const response = await fetch(`${API_URL}/complaints`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token()}`
        },
        body: complaintData
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Failed to submit complaint.');
      }

      setMessage('Your complaint has been submitted successfully!');

      setFormData({
        title: '',
        category: '',
        description: '',
        location: '',
        severityLevel: 'Moderate',
        affectedPeopleEstimate: '1'
      });

      setImage(null);
      setImagePreview('');
      setSelectedLocation(null);
      setMatches([]);
      setCheckNote('');

      e.target.reset();
    } catch (error) {
      setMessage(error.message || 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="report-page">
     <header className="report-header">
  <Link to="/" className="auth-logo">
    Civi<span>Synq</span>
  </Link>

  <div className="report-header-actions">
    <Link to="/dashboard" className="report-back">
      Back to Dashboard
    </Link>

    <Link
      to="/profile"
      className="report-profile-link"
      aria-label="My Profile"
      title="My Profile"
    >
      <svg
        viewBox="0 0 24 24"
        width="23"
        height="23"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="8" r="4" />
        <path d="M5 21a7 7 0 0 1 14 0" />
      </svg>
    </Link>
  </div>
</header>

      <main className="report-container">
        <div className="report-heading">
          <p>MAKE YOUR CITY BETTER</p>
          <h1>Report a Civic Issue</h1>
          <span>
            Help us identify and resolve problems in your neighbourhood.
          </span>
        </div>

        <form className="report-form" onSubmit={handleSubmit}>
          <label>Issue Title</label>

          <input
            type="text"
            name="title"
            placeholder="Example: Garbage overflowing near main road"
            value={formData.title}
            onChange={handleChange}
            maxLength={120}
            required
          />

          <label>Issue Category</label>

          <select
            name="category"
            value={formData.category}
            onChange={handleChange}
            required
          >
            <option value="">Select issue category</option>
            <option value="Road Damage">Road Damage</option>
            <option value="Water Supply">Water Supply</option>
            <option value="Garbage">Garbage / Waste</option>
            <option value="Electricity">Electricity</option>
            <option value="Drainage">Drainage</option>
            <option value="Other">Other</option>
          </select>

          <label>Describe the Issue</label>

          <textarea
            name="description"
            placeholder="Explain the problem in detail..."
            value={formData.description}
            onChange={handleChange}
            rows="5"
            maxLength={3000}
            required
          />

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))',
              gap: 12,
              marginTop: 8
            }}
          >
            <div>
              <label>Estimated Severity</label>

              <select
                name="severityLevel"
                value={formData.severityLevel}
                onChange={handleChange}
              >
                <option value="Low">Low</option>
                <option value="Moderate">Moderate</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
            </div>

            <div>
              <label>Estimated People Affected</label>

              <input
                type="number"
                name="affectedPeopleEstimate"
                min="1"
                max="100000"
                value={formData.affectedPeopleEstimate}
                onChange={handleChange}
                required
              />
            </div>
          </div>

          <small>
            These are citizen estimates used as one factor in the Civic Impact
            Score, not verified population counts.
          </small>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 8,
              alignItems: 'center',
              marginTop: 4
            }}
          >
            <select
              aria-label="Voice input language"
              value={voiceLanguage}
              onChange={event => setVoiceLanguage(event.target.value)}
              style={{ maxWidth: 150 }}
            >
              <option value="en-IN">English</option>
              <option value="kn-IN">ಕನ್ನಡ</option>
            </select>

            <button
              type="button"
              onClick={toggleVoiceInput}
              style={{ padding: '9px 12px' }}
            >
              {listening ? 'Stop voice input' : '🎙 Speak description'}
            </button>

            <small>
              Voice recognition depends on browser and microphone support.
            </small>
          </div>

          <div style={{ marginTop: 16 }}>
            <LocationPicker
              value={formData.location}
              onAddressChange={handleAddressChange}
              onLocationSelect={handleLocationSelect}
            />
          </div>

          <button
            type="button"
            onClick={checkSimilarComplaints}
            disabled={checking || loading}
            style={{ margin: '14px 0', background: '#0f766e' }}
          >
            {checking ? 'Checking...' : 'Check Similar Complaints'}
          </button>

          {checkNote && (
            <p style={{ fontSize: 13, color: '#475569' }}>
              {checkNote}
            </p>
          )}

          {matches.length > 0 && (
            <section
              style={{
                border: '1px solid #cbd5e1',
                borderRadius: 12,
                padding: 14,
                margin: '10px 0 18px'
              }}
            >
              <h3 style={{ marginTop: 0 }}>
                Possible existing reports
              </h3>

              <p style={{ fontSize: 13 }}>
                If this is the same issue, support the existing report instead
                of creating another one. If it is a different issue, continue
                with your new report.
              </p>

              {matches.map(item => (
                <article
                  key={item._id}
                  style={{
                    borderTop: '1px solid #e2e8f0',
                    padding: '12px 0'
                  }}
                >
                  <strong>{item.title}</strong>

                  <p style={{ margin: '5px 0' }}>
                    {item.location} · {item.status}
                  </p>

                  <small>
                    {item.matchReason}
                    {item.distanceMetres != null
                      ? ` · ${item.distanceMetres} m away`
                      : ''}
                  </small>

                  <div>
                    <button
                      type="button"
                      onClick={() => supportExisting(item._id)}
                      style={{ marginTop: 8 }}
                    >
                      I Face This Too
                    </button>
                  </div>
                </article>
              ))}
            </section>
          )}

          <label>Before Photo — Original Issue Evidence (Required)</label>

          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleImageChange}
            required
          />

          {imagePreview && (
            <div style={{ marginTop: 12 }}>
              <p>Before photo preview:</p>

              <img
                src={imagePreview}
                alt="Before repair evidence preview"
                style={{
                  width: '100%',
                  maxWidth: 300,
                  maxHeight: 220,
                  objectFit: 'cover',
                  borderRadius: 10
                }}
              />
            </div>
          )}

          <p style={{ fontSize: 12, color: '#777' }}>
            Before photo is required. Accepted formats: JPG, PNG, WEBP.
            Maximum size: 5 MB.
          </p>

          {message && (
            <p
              role="status"
              style={{
                color:
                  message.includes('successfully') ||
                  message.includes('No likely')
                    ? '#16a34a'
                    : '#dc2626',
                fontSize: 14
              }}
            >
              {message}
            </p>
          )}

          <button type="submit" disabled={loading}>
            {loading ? 'Submitting...' : 'Submit Issue Report'}
          </button>
        </form>
      </main>
    </div>
  );
}

export default ReportIssue;
