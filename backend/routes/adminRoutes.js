const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');

const Complaint = require('../models/Complaint');
const Notification = require('../models/Notification');
const authMiddleware = require('../middleware/authMiddleware');

// Admin access protection
const adminOnly = (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Access denied. Admins only.' });
  }
  next();
};

// Get all complaints
router.get('/all', authMiddleware, adminOnly, async (req, res) => {
  try {
    const complaints = await Complaint.find()
      .populate('reportedBy', 'fullName email')
      .sort({ createdAt: -1 });
    res.status(200).json({ complaints });
  } catch (error) {
    console.error('Unable to fetch complaints:', error);
    res.status(500).json({ message: 'Unable to fetch complaints.' });
  }
});

// Admin queue for possible duplicate reports.
router.get('/duplicate-reviews', authMiddleware, adminOnly, async (req, res) => {
  try {
    const complaints = await Complaint.find({ duplicateReviewStatus: 'Pending Review', duplicateOf: null })
      .populate('reportedBy', 'fullName email')
      .sort({ createdAt: -1 });
    res.json({ complaints });
  } catch (error) {
    res.status(500).json({ message: 'Unable to fetch duplicate review queue.' });
  }
});

// Confirm a duplicate and link it to a canonical complaint without deleting either record.
router.patch('/:id/merge-duplicate', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { masterComplaintId } = req.body;
    if (!masterComplaintId || !mongoose.isValidObjectId(masterComplaintId) || !mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Valid complaint IDs are required.' });
    }
    if (String(masterComplaintId) === String(req.params.id)) {
      return res.status(400).json({ message: 'A complaint cannot be merged into itself.' });
    }
    const [duplicate, master] = await Promise.all([
      Complaint.findById(req.params.id),
      Complaint.findById(masterComplaintId)
    ]);
    if (!duplicate || !master) return res.status(404).json({ message: 'Complaint not found.' });
    if (duplicate.category !== master.category || master.duplicateOf) {
      return res.status(400).json({ message: 'Choose a canonical complaint in the same category.' });
    }
    duplicate.duplicateOf = master._id;
    duplicate.duplicateReviewStatus = 'Confirmed';
    await duplicate.save();
    master.duplicateComplaints.addToSet(duplicate._id);
    for (const supporter of duplicate.supportedBy || []) master.supportedBy.addToSet(supporter);
    await master.save();
    res.json({ message: 'Duplicate linked successfully. Original report has been preserved.', duplicate, master });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Unable to confirm duplicate.' });
  }
});

router.patch('/:id/reject-duplicate', authMiddleware, adminOnly, async (req, res) => {
  try {
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    complaint.duplicateReviewStatus = 'Rejected';
    await complaint.save();
    res.json({ message: 'Duplicate suggestion rejected.', complaint });
  } catch (error) {
    res.status(500).json({ message: 'Unable to reject duplicate suggestion.' });
  }
});

// Civic Memory: recurring locations grouped by category and normalized location text.
router.get('/civic-memory', authMiddleware, adminOnly, async (req, res) => {
  try {
    const records = await Complaint.find({ duplicateOf: null })
      .select('title category location latitude longitude status createdAt recurrenceCount recurrenceHistory')
      .sort({ createdAt: -1 }).lean();
    const groups = new Map();
    for (const item of records) {
      const key = `${item.category}|${String(item.location || '').toLowerCase().trim()}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    const recurring = [...groups.values()]
      .filter((items) => items.length >= 2)
      .map((items) => ({
        category: items[0].category,
        location: items[0].location,
        recurrenceCount: items.length - 1,
        latestStatus: items[0].status,
        reports: items
      }));
    res.json({ recurringIssues: recurring, totalRecurringLocations: recurring.length });
  } catch (error) {
    res.status(500).json({ message: 'Unable to fetch Civic Memory insights.' });
  }
});

// Public Asset Health Monitor. This is a transparent location-based risk estimate,
// not a physical inspection or a prediction that an asset will fail.
router.get('/asset-health', authMiddleware, adminOnly, async (req, res) => {
  try {
    const records = await Complaint.find({ duplicateOf: null })
      .select('title category location latitude longitude status createdAt')
      .sort({ createdAt: -1 })
      .lean();

    const groups = new Map();
    for (const complaint of records) {
      const normalizedLocation = String(complaint.location || '').trim().toLowerCase();
      if (!normalizedLocation) continue;
      const key = `${complaint.category}|${normalizedLocation}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(complaint);
    }

    const severityPoints = {
      Electricity: 15,
      'Road Damage': 13,
      'Water Supply': 12,
      Drainage: 12,
      Garbage: 7,
      Other: 5
    };

    const assets = [...groups.entries()].map(([key, items]) => {
      const now = Date.now();
      const unresolved = items.filter((item) => item.status !== 'Resolved');
      const oldestOpen = unresolved.reduce((oldest, item) => {
        const date = new Date(item.createdAt).getTime();
        return !oldest || date < oldest ? date : oldest;
      }, null);
      const oldestUnresolvedDays = oldestOpen
        ? Math.max(0, Math.floor((now - oldestOpen) / 86400000))
        : 0;

      const volumeRisk = Math.min(items.length * 5, 25);
      const unresolvedRisk = Math.min(unresolved.length * 5, 20);
      const recurrenceRisk = Math.min(Math.max(items.length - 1, 0) * 7, 20);
      const durationRisk = unresolved.length
        ? Math.min(Math.floor(oldestUnresolvedDays / 3) * 2, 20)
        : 0;
      const categoryRisk = severityPoints[items[0].category] || 5;
      const riskScore = Math.min(100, volumeRisk + unresolvedRisk + recurrenceRisk + durationRisk + categoryRisk);
      const healthScore = Math.max(0, 100 - riskScore);
      const riskLevel = riskScore >= 65 ? 'Critical' : riskScore >= 35 ? 'Needs Attention' : 'Healthy';

      let recommendation = 'Continue routine monitoring and update the record if new reports arrive.';
      if (riskLevel === 'Critical') recommendation = 'Prioritize an on-site inspection and review the unresolved reports.';
      else if (riskLevel === 'Needs Attention') recommendation = 'Schedule a follow-up inspection and check whether the reported issue is recurring.';
      else if (unresolved.length > 0) recommendation = 'Review the open complaint and monitor the location.';

      return {
        key,
        category: items[0].category,
        location: items[0].location,
        healthScore,
        riskScore,
        riskLevel,
        totalReports: items.length,
        unresolvedReports: unresolved.length,
        recurringReports: Math.max(0, items.length - 1),
        oldestUnresolvedDays,
        recommendation,
        latestStatus: items[0].status,
        latestReportedAt: items[0].createdAt
      };
    }).sort((a, b) => a.healthScore - b.healthScore);

    res.json({ assets, scoringNote: 'Health scores are rule-based estimates from complaint records, not verified physical asset condition.' });
  } catch (error) {
    console.error('Asset health calculation failed:', error);
    res.status(500).json({ message: 'Unable to calculate asset health.' });
  }
});

// Update complaint status and notify citizen
router.patch('/:id/status', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { status } = req.body;
    const allowedStatuses = ['Pending', 'In Progress', 'Resolved'];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ message: 'Invalid complaint status.' });
    }
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    if (status === 'Resolved' && !complaint.afterImage) {
      return res.status(400).json({ message: 'Upload an after-repair photo before marking this complaint resolved.' });
    }

    const previousStatus = complaint.status;
    complaint.status = status;
    if (previousStatus !== status) {
      complaint.statusHistory.push({ status, changedAt: new Date(), changedBy: req.user.id });
      complaint.lifecycleHistory.push({
        event: 'Complaint status updated',
        details: `Status changed from ${previousStatus} to ${status}.`,
        actor: req.user.id,
        actorRole: 'admin'
      });
    }
    await complaint.save();

    if (previousStatus !== status) {
      try {
        await Notification.create({
          recipient: complaint.reportedBy,
          complaint: complaint._id,
          title: 'Complaint Status Updated',
          message: `Your complaint "${complaint.title}" has been updated from ${previousStatus} to ${status}.`,
          status,
          isRead: false
        });
      } catch (notificationError) {
        console.error('Notification creation failed:', notificationError.message);
      }
    }

    res.status(200).json({ message: 'Complaint status updated successfully.', complaint });
  } catch (error) {
    console.error('Unable to update complaint status:', error);
    res.status(500).json({ message: 'Unable to update complaint status.' });
  }
});

module.exports = router;