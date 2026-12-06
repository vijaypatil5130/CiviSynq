const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema({
  text: { type: String, required: true, trim: true, maxlength: 1000 },
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now }
});

const lifecycleEventSchema = new mongoose.Schema({
  event: { type: String, required: true, trim: true },
  details: { type: String, default: '' },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  actorRole: { type: String, enum: ['citizen', 'admin', 'system'], default: 'system' },
  createdAt: { type: Date, default: Date.now }
});

const resolutionVoteSchema = new mongoose.Schema({
  citizen: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  decision: { type: String, enum: ['resolved', 'still_exists'], required: true },
  note: { type: String, maxlength: 500, default: '' },
  createdAt: { type: Date, default: Date.now }
});

const complaintSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  category: { type: String, required: true },
  description: { type: String, required: true, trim: true },
  severityLevel: { type: String, enum: ['Low', 'Moderate', 'High', 'Critical'], default: 'Moderate' },
  affectedPeopleEstimate: { type: Number, min: 1, max: 100000, default: 1 },
  location: { type: String, required: true, trim: true },
  latitude: { type: Number, default: null },
  longitude: { type: Number, default: null },

  // Original citizen evidence (legacy `image` is retained for compatibility).
  image: { type: String, default: '' },
  beforeImage: { type: String, default: '' },
  afterImage: { type: String, default: '' },
  afterImageUploadedAt: { type: Date, default: null },

  reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['Pending', 'In Progress', 'Resolved'], default: 'Pending' },

  department: { type: String, trim: true, default: '' },
  assignedStaff: { type: String, trim: true, default: '' },
  assignedAt: { type: Date, default: null },
  ward: { type: String, trim: true, default: '' },

  slaDueAt: { type: Date, default: null },
  escalatedAt: { type: Date, default: null },
  escalationLevel: { type: Number, default: 0 },

  impactScore: { type: Number, default: 0 },
  impactFactors: {
    severity: { type: Number, default: 0 },
    affectedPeople: { type: Number, default: 0 },
    recurrence: { type: Number, default: 0 },
    age: { type: Number, default: 0 },
    support: { type: Number, default: 0 }
  },

  verificationStatus: {
    type: String,
    enum: ['Not Requested', 'Awaiting Verification', 'Verified', 'Disputed'],
    default: 'Not Requested'
  },
  resolutionVotes: { type: [resolutionVoteSchema], default: [] },

  duplicateOf: { type: mongoose.Schema.Types.ObjectId, ref: 'Complaint', default: null },
  duplicateComplaints: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Complaint' }],
  duplicateReviewStatus: { type: String, enum: ['None', 'Pending Review', 'Confirmed', 'Rejected'], default: 'None' },
  recurrenceCount: { type: Number, default: 0 },
  recurrenceHistory: [{
    complaint: { type: mongoose.Schema.Types.ObjectId, ref: 'Complaint' },
    status: String,
    reportedAt: Date
  }],
  statusHistory: [{
    status: String,
    changedAt: { type: Date, default: Date.now },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    note: { type: String, default: '' }
  }],
  lifecycleHistory: { type: [lifecycleEventSchema], default: [] },

  supportedBy: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    default: []
  },
  comments: { type: [commentSchema], default: [] }
}, { timestamps: true });

complaintSchema.index({ category: 1, status: 1, createdAt: -1 });
complaintSchema.index({ latitude: 1, longitude: 1 });
complaintSchema.index({ ward: 1, status: 1 });

module.exports = mongoose.model('Complaint', complaintSchema);
