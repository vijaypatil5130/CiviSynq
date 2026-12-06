const express = require('express');
const mongoose = require('mongoose');
const { Readable } = require('stream');
const Complaint = require('../models/Complaint');
const Notification = require('../models/Notification');
const authMiddleware = require('../middleware/authMiddleware');
const upload = require('../middleware/uploadMiddleware');
const cloudinary = require('../config/cloudinary');

const router = express.Router();

const adminOnly = (req, res, next) => req.user.role === 'admin'
  ? next()
  : res.status(403).json({ message: 'Admins only.' });

const citizenOnly = (req, res, next) => req.user.role === 'citizen'
  ? next()
  : res.status(403).json({ message: 'Citizens only.' });

const distanceMetres = (aLat, aLng, bLat, bLng) => {
  const rad = value => value * Math.PI / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const severityByCategory = {
  Electricity: 24,
  'Water Supply': 22,
  Drainage: 20,
  'Road Damage': 18,
  Garbage: 12,
  Other: 10
};

const calculateImpact = complaint => {
  const severityWeight = { Low: 6, Moderate: 12, High: 19, Critical: 25 };
  const severity = severityWeight[complaint.severityLevel] || severityByCategory[complaint.category] || 10;
  const affectedPeople = Math.min(Number(complaint.affectedPeopleEstimate) || 1, 1000) / 1000 * 20;
  const recurrence = Math.min(complaint.recurrenceCount || 0, 10) * 2;
  const ageDays = Math.max(0, (Date.now() - new Date(complaint.createdAt).getTime()) / 86400000);
  const age = Math.min(ageDays * 0.7, 20);
  const support = Math.min(complaint.supportedBy?.length || 0, 20) * 0.6;
  const score = Math.min(100, Math.round(severity + affectedPeople + recurrence + age + support));
  return {
    score,
    factors: {
      severity,
      affectedPeople: Math.round(affectedPeople),
      recurrence,
      age: Math.round(age),
      support: Math.round(support)
    }
  };
};

const uploadBuffer = buffer => new Promise((resolve, reject) => {
  const stream = cloudinary.uploader.upload_stream(
    { folder: 'civisynq/resolution-evidence', resource_type: 'image' },
    (error, result) => error ? reject(error) : resolve(result)
  );
  Readable.from([buffer]).pipe(stream);
});

// Two-way geocoding support. Photon is used without a client-side API key.
router.get('/geocode/search', async (req, res) => {
  try {
    const query = String(req.query.q || '').trim();
    if (query.length < 3) return res.json({ results: [] });
    if (query.length > 160) return res.status(400).json({ message: 'Search text is too long.' });

    const url = new URL('https://photon.komoot.io/api/');
    url.searchParams.set('q', query);
    url.searchParams.set('lat', '15.3647');
    url.searchParams.set('lon', '75.1240');
    url.searchParams.set('limit', '6');

    const response = await fetch(url, {
      headers: { 'User-Agent': 'CiviSynq/1.0 civic-issue-location-search' }
    });
    if (!response.ok) throw new Error('Geocoding provider unavailable.');
    const data = await response.json();
    const results = (data.features || []).map(feature => {
      const [lng, lat] = feature.geometry.coordinates;
      const p = feature.properties || {};
      const label = [p.name, p.street, p.district, p.city, p.state].filter(Boolean)
        .filter((value, index, arr) => arr.indexOf(value) === index).join(', ');
      return { label: label || query, lat, lng };
    });
    res.json({ results });
  } catch (error) {
    console.error('Location search failed:', error.message);
    res.status(502).json({ message: 'Location search is temporarily unavailable.' });
  }
});

router.get('/geocode/reverse', async (req, res) => {
  try {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ message: 'Valid coordinates are required.' });
    }
    const url = new URL('https://photon.komoot.io/reverse');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lng));
    const response = await fetch(url, {
      headers: { 'User-Agent': 'CiviSynq/1.0 civic-issue-location-search' }
    });
    if (!response.ok) throw new Error('Reverse geocoding provider unavailable.');
    const data = await response.json();
    const p = data.features?.[0]?.properties || {};
    const label = [p.name, p.street, p.district, p.city, p.state]
      .filter(Boolean).filter((value, index, arr) => arr.indexOf(value) === index).join(', ');
    res.json({ location: label || `${lat.toFixed(6)}, ${lng.toFixed(6)}` });
  } catch (error) {
    console.error('Reverse geocoding failed:', error.message);
    res.status(502).json({ message: 'Could not find an address for this map point.' });
  }
});

// Optional Gemini image helper. No key is stored in source code.
router.post('/ai/suggest', authMiddleware, citizenOnly, upload.single('image'), async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        message: 'AI image suggestions are not enabled yet. Add GEMINI_API_KEY to the backend environment to activate this feature.'
      });
    }
    if (!req.file) return res.status(400).json({ message: 'Upload an issue photo first.' });

    const mimeType = req.file.mimetype;
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(mimeType)) return res.status(400).json({ message: 'Use JPG, PNG or WEBP.' });

    const prompt = `Analyze this photo for a civic issue. Choose exactly one category from Garbage, Road Damage, Electricity, Water Supply, Drainage, Other. Return only valid JSON with keys category, title, description, confidence. Do not claim certainty if the photo is unclear. Keep title under 100 characters and description under 300 characters.`;
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: req.file.buffer.toString('base64') } }
          ]
        }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2 }
      })
    });
    const data = await response.json();
    if (!response.ok) {
      console.error('Gemini request failed:', data.error?.message || response.status);
      return res.status(502).json({ message: 'AI could not analyze this image right now.' });
    }
    const raw = data.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('') || '';
    const suggestion = JSON.parse(raw);
    const allowedCategories = ['Garbage', 'Road Damage', 'Electricity', 'Water Supply', 'Drainage', 'Other'];
    if (!allowedCategories.includes(suggestion.category)) suggestion.category = 'Other';
    res.json({ suggestion });
  } catch (error) {
    console.error('AI suggestion error:', error.message);
    res.status(502).json({ message: 'Unable to generate an AI suggestion for this image.' });
  }
});

// Admin intelligence: impact ranking, nearby complaint clusters and ward performance.
router.get('/admin/overview', authMiddleware, adminOnly, async (req, res) => {
  try {
    const records = await Complaint.find({ duplicateOf: null })
      .populate('reportedBy', 'fullName')
      .sort({ createdAt: -1 }).lean();

    const ranked = records.map(item => {
      const impact = calculateImpact(item);
      return { ...item, impactScore: impact.score, impactFactors: impact.factors };
    }).sort((a, b) => b.impactScore - a.impactScore);

    const remaining = new Set(records.map(item => String(item._id)));
    const rippleClusters = [];
    while (remaining.size) {
      const firstId = remaining.values().next().value;
      const first = records.find(item => String(item._id) === firstId);
      remaining.delete(firstId);
      if (first.latitude == null || first.longitude == null) continue;
      const cluster = [first];
      let changed = true;
      while (changed) {
        changed = false;
        for (const id of [...remaining]) {
          const candidate = records.find(item => String(item._id) === id);
          if (!candidate || candidate.latitude == null || candidate.longitude == null) continue;
          const connected = cluster.some(item =>
            item.category === candidate.category &&
            distanceMetres(item.latitude, item.longitude, candidate.latitude, candidate.longitude) <= 500
          );
          if (connected) {
            cluster.push(candidate);
            remaining.delete(id);
            changed = true;
          }
        }
      }
      if (cluster.length >= 2) {
        rippleClusters.push({
          category: first.category,
          reportCount: cluster.length,
          locations: cluster.map(item => ({ id: item._id, title: item.title, location: item.location, latitude: item.latitude, longitude: item.longitude, status: item.status })),
          center: {
            latitude: cluster.reduce((sum, item) => sum + item.latitude, 0) / cluster.length,
            longitude: cluster.reduce((sum, item) => sum + item.longitude, 0) / cluster.length
          }
        });
      }
    }

    const wardMap = new Map();
    for (const item of records) {
      const ward = item.ward?.trim() || 'Ward not assigned';
      if (!wardMap.has(ward)) wardMap.set(ward, { ward, total: 0, resolved: 0, pending: 0, inProgress: 0, totalResolutionHours: 0, resolvedTimes: 0 });
      const row = wardMap.get(ward);
      row.total += 1;
      if (item.status === 'Resolved') {
        row.resolved += 1;
        row.totalResolutionHours += (new Date(item.updatedAt) - new Date(item.createdAt)) / 3600000;
        row.resolvedTimes += 1;
      } else if (item.status === 'Pending') row.pending += 1;
      else row.inProgress += 1;
    }
    const wardPerformance = [...wardMap.values()].map(row => ({
      ...row,
      resolutionRate: row.total ? Math.round(row.resolved / row.total * 100) : 0,
      averageResolutionHours: row.resolvedTimes ? Math.round(row.totalResolutionHours / row.resolvedTimes) : null
    })).sort((a, b) => b.total - a.total);

    const now = Date.now();
    const overdue = records.filter(item => item.status !== 'Resolved' && item.slaDueAt && new Date(item.slaDueAt).getTime() < now);
    res.json({
      rankedComplaints: ranked.slice(0, 20),
      rippleClusters,
      wardPerformance,
      overdueComplaints: overdue.map(item => ({ _id: item._id, title: item.title, category: item.category, location: item.location, department: item.department, slaDueAt: item.slaDueAt, escalationLevel: item.escalationLevel })),
      summary: {
        highImpact: ranked.filter(item => item.impactScore >= 65).length,
        rippleClusters: rippleClusters.length,
        wardsTracked: wardPerformance.filter(item => item.ward !== 'Ward not assigned').length,
        overdue: overdue.length
      }
    });
  } catch (error) {
    console.error('Civic intelligence overview failed:', error);
    res.status(500).json({ message: 'Unable to calculate civic intelligence insights.' });
  }
});

// Assign a complaint to a department/staff member and set its ward.
router.patch('/admin/:id/assignment', authMiddleware, adminOnly, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid complaint ID.' });
    const department = String(req.body.department || '').trim();
    const assignedStaff = String(req.body.assignedStaff || '').trim();
    const ward = String(req.body.ward || '').trim();
    if (!department) return res.status(400).json({ message: 'Select a responsible department.' });
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });

    complaint.department = department.slice(0, 100);
    complaint.assignedStaff = assignedStaff.slice(0, 100);
    complaint.ward = ward.slice(0, 80);
    complaint.assignedAt = new Date();
    complaint.lifecycleHistory.push({
      event: 'Assigned to department',
      details: `${complaint.department}${complaint.assignedStaff ? ` — ${complaint.assignedStaff}` : ''}${complaint.ward ? ` — ${complaint.ward}` : ''}`,
      actor: req.user.id,
      actorRole: 'admin'
    });
    await complaint.save();
    res.json({ message: 'Department assignment saved.', complaint });
  } catch (error) {
    console.error('Assignment update failed:', error);
    res.status(500).json({ message: 'Unable to save department assignment.' });
  }
});

// Admin must provide an after-repair image before a complaint can enter verification.
router.post('/admin/:id/after-photo', authMiddleware, adminOnly, upload.single('afterImage'), async (req, res) => {
  let uploaded = null;
  let complaintSaved = false;
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid complaint ID.' });
    if (!req.file) return res.status(400).json({ message: 'Upload an after-repair photo.' });
    uploaded = await uploadBuffer(req.file.buffer);
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) {
      await cloudinary.uploader.destroy(uploaded.public_id);
      return res.status(404).json({ message: 'Complaint not found.' });
    }
    complaint.afterImage = uploaded.secure_url;
    complaint.afterImageUploadedAt = new Date();
    complaint.status = 'Resolved';
    complaint.verificationStatus = 'Awaiting Verification';
    complaint.resolutionVotes = [];
    complaint.statusHistory.push({ status: 'Resolved', changedAt: new Date(), changedBy: req.user.id, note: 'After-repair evidence uploaded; awaiting citizen verification.' });
    complaint.lifecycleHistory.push({ event: 'Repair evidence uploaded', details: 'Admin uploaded an after-repair photograph. Awaiting citizen verification.', actor: req.user.id, actorRole: 'admin' });
    await complaint.save();
    complaintSaved = true;
    try {
      await Notification.create({
        recipient: complaint.reportedBy,
        complaint: complaint._id,
        title: 'Repair evidence ready for verification',
        message: `An after-repair photo was uploaded for "${complaint.title}". Please verify whether the issue is resolved.`,
        status: 'Resolved',
        isRead: false
      });
    } catch (notificationError) {
      console.error('After-photo notification failed:', notificationError.message);
    }
    res.json({ message: 'After photo uploaded. Citizen verification is now open.', complaint });
  } catch (error) {
    if (uploaded?.public_id && !complaintSaved) {
      try { await cloudinary.uploader.destroy(uploaded.public_id); } catch (_) {}
    }
    console.error('After-photo upload failed:', error);
    res.status(500).json({ message: 'Unable to upload after-repair photo.' });
  }
});

// Citizens who reported or supported an issue can verify or dispute the repair.
router.post('/citizen/:id/verify', authMiddleware, citizenOnly, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid complaint ID.' });
    const decision = req.body.decision;
    const note = String(req.body.note || '').trim().slice(0, 500);
    if (!['resolved', 'still_exists'].includes(decision)) return res.status(400).json({ message: 'Choose whether the issue is resolved or still exists.' });

    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    const citizenId = String(req.user.id);
    const isEligible = String(complaint.reportedBy) === citizenId ||
      (complaint.supportedBy || []).some(id => String(id) === citizenId);
    if (!isEligible) return res.status(403).json({ message: 'Only the reporting citizen or a citizen who supported this issue can verify it.' });
    if (!complaint.afterImage || complaint.verificationStatus === 'Not Requested') {
      return res.status(409).json({ message: 'This complaint is not awaiting repair verification.' });
    }

    const previousVote = complaint.resolutionVotes.find(vote => String(vote.citizen) === citizenId);
    if (previousVote) {
      previousVote.decision = decision;
      previousVote.note = note;
      previousVote.createdAt = new Date();
    } else {
      complaint.resolutionVotes.push({ citizen: req.user.id, decision, note });
    }

    const disputed = complaint.resolutionVotes.some(vote => vote.decision === 'still_exists');
    const positiveVotes = complaint.resolutionVotes.filter(vote => vote.decision === 'resolved').length;
    if (disputed) {
      complaint.verificationStatus = 'Disputed';
      complaint.status = 'In Progress';
      complaint.lifecycleHistory.push({ event: 'Citizen disputed resolution', details: note || 'A citizen reported that the issue still exists. Admin review is required.', actor: req.user.id, actorRole: 'citizen' });
      complaint.statusHistory.push({ status: 'In Progress', changedAt: new Date(), changedBy: req.user.id, note: 'Citizen disputed repair evidence.' });
      try {
        await Notification.create({
          recipient: complaint.reportedBy,
          complaint: complaint._id,
          title: 'Resolution disputed',
          message: `A citizen reported that "${complaint.title}" still exists. The complaint needs admin review.`,
          status: 'In Progress',
          isRead: false
        });
      } catch (notificationError) {
        console.error('Resolution dispute notification failed:', notificationError.message);
      }
    } else if (positiveVotes >= 1) {
      complaint.verificationStatus = 'Verified';
      complaint.lifecycleHistory.push({ event: 'Resolution verified by citizen', details: 'A reporting or supporting citizen confirmed the repair.', actor: req.user.id, actorRole: 'citizen' });
    }
    await complaint.save();
    res.json({ message: disputed ? 'Your dispute was recorded and the complaint returned for review.' : 'Thank you. Your verification was recorded.', complaint });
  } catch (error) {
    console.error('Citizen verification failed:', error);
    res.status(500).json({ message: 'Unable to record resolution verification.' });
  }
});

// Nearby issue feed based on the latest location reported by the signed-in citizen.
router.get('/citizen/area-alerts', authMiddleware, citizenOnly, async (req, res) => {
  try {
    const latest = await Complaint.findOne({ reportedBy: req.user.id, latitude: { $ne: null }, longitude: { $ne: null } })
      .sort({ createdAt: -1 }).select('latitude longitude').lean();
    if (!latest) return res.json({ alerts: [], note: 'Report an issue with a map location to establish your area for nearby alerts.' });

    const records = await Complaint.find({
      duplicateOf: null,
      status: { $ne: 'Resolved' },
      latitude: { $ne: null },
      longitude: { $ne: null }
    }).sort({ createdAt: -1 }).limit(250).select('title category location latitude longitude status createdAt impactScore').lean();

    const alerts = records.map(item => ({
      ...item,
      distanceMetres: Math.round(distanceMetres(latest.latitude, latest.longitude, item.latitude, item.longitude))
    })).filter(item => item.distanceMetres <= 3000)
      .sort((a, b) => a.distanceMetres - b.distanceMetres).slice(0, 12);
    res.json({ alerts, radiusMetres: 3000, note: 'Nearby unresolved issues are estimated from your latest reported map location.' });
  } catch (error) {
    console.error('Area alert feed failed:', error);
    res.status(500).json({ message: 'Unable to load nearby civic alerts.' });
  }
});

module.exports = router;
