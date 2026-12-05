const express = require('express');
const router = express.Router();

const Complaint = require('../models/Complaint');
const Notification = require('../models/Notification');
const authMiddleware = require('../middleware/authMiddleware');

// Admin access protection
const adminOnly = (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({
      message: 'Access denied. Admins only.'
    });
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
    res.status(500).json({
      message: 'Unable to fetch complaints.'
    });
  }
});


// Admin queue for possible duplicate reports.
router.get('/duplicate-reviews', authMiddleware, adminOnly, async (req, res) => {
  try {
    const complaints = await Complaint.find({ duplicateReviewStatus: 'Pending Review', duplicateOf: null })
      .populate('reportedBy', 'fullName email').sort({ createdAt: -1 });
    res.json({ complaints });
  } catch (error) { res.status(500).json({ message: 'Unable to fetch duplicate review queue.' }); }
});

// Confirm a duplicate and link it to a canonical complaint without deleting either record.
router.patch('/:id/merge-duplicate', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { masterComplaintId } = req.body;
    if (!masterComplaintId || !require('mongoose').isValidObjectId(masterComplaintId) || !require('mongoose').isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Valid complaint IDs are required.' });
    if (String(masterComplaintId) === String(req.params.id)) return res.status(400).json({ message: 'A complaint cannot be merged into itself.' });
    const [duplicate, master] = await Promise.all([Complaint.findById(req.params.id), Complaint.findById(masterComplaintId)]);
    if (!duplicate || !master) return res.status(404).json({ message: 'Complaint not found.' });
    if (duplicate.category !== master.category || master.duplicateOf) return res.status(400).json({ message: 'Choose a canonical complaint in the same category.' });
    duplicate.duplicateOf = master._id; duplicate.duplicateReviewStatus = 'Confirmed'; await duplicate.save();
    master.duplicateComplaints.addToSet(duplicate._id);
    for (const supporter of duplicate.supportedBy || []) master.supportedBy.addToSet(supporter);
    await master.save();
    res.json({ message: 'Duplicate linked successfully. Original report has been preserved.', duplicate, master });
  } catch (error) { console.error(error); res.status(500).json({ message: 'Unable to confirm duplicate.' }); }
});

router.patch('/:id/reject-duplicate', authMiddleware, adminOnly, async (req, res) => {
  try {
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) return res.status(404).json({ message: 'Complaint not found.' });
    complaint.duplicateReviewStatus = 'Rejected'; await complaint.save();
    res.json({ message: 'Duplicate suggestion rejected.', complaint });
  } catch (error) { res.status(500).json({ message: 'Unable to reject duplicate suggestion.' }); }
});

// Civic Memory: recurring locations grouped by category and approximate place.
router.get('/civic-memory', authMiddleware, adminOnly, async (req, res) => {
  try {
    const records = await Complaint.find({ duplicateOf: null }).select('title category location latitude longitude status createdAt recurrenceCount recurrenceHistory').sort({ createdAt: -1 }).lean();
    const groups = new Map();
    for (const item of records) {
      const key = `${item.category}|${String(item.location || '').toLowerCase().trim()}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    const recurring = [...groups.values()].filter((items) => items.length >= 2).map((items) => ({ category: items[0].category, location: items[0].location, recurrenceCount: items.length - 1, latestStatus: items[0].status, reports: items }));
    res.json({ recurringIssues: recurring, totalRecurringLocations: recurring.length });
  } catch (error) { res.status(500).json({ message: 'Unable to fetch Civic Memory insights.' }); }
});

// Update complaint status and notify citizen
router.patch('/:id/status', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { status } = req.body;

    const allowedStatuses = ['Pending', 'In Progress', 'Resolved'];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        message: 'Invalid complaint status.'
      });
    }

    const complaint = await Complaint.findById(req.params.id);

    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found.'
      });
    }

    const previousStatus = complaint.status;

    complaint.status = status;
    complaint.statusHistory.push({ status, changedAt: new Date() });
    await complaint.save();

    // Create notification only when the status actually changes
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
        console.error(
          'Notification creation failed:',
          notificationError.message
        );
      }
    }

    res.status(200).json({
      message: 'Complaint status updated successfully.',
      complaint
    });
  } catch (error) {
    res.status(500).json({
      message: 'Unable to update complaint status.'
    });
  }
});

module.exports = router;