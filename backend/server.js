
require('dotenv').config();

const path = require('path');
const fs = require('fs');
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const authRoutes = require('./routes/authRoutes');
const complaintRoutes = require('./routes/complaintRoutes');
const adminRoutes = require('./routes/adminRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const intelligenceRoutes = require('./routes/intelligenceRoutes');

const app = express();
const PORT = process.env.PORT || 5000;

// Check required environment variables before starting.
if (!process.env.MONGO_URI || !process.env.JWT_SECRET) {
  console.error('Missing MONGO_URI or JWT_SECRET in backend/.env');
  process.exit(1);
}

// Ensure the uploads directory exists.
const uploadsDirectory = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadsDirectory, { recursive: true });

// CORS configuration.
const allowedOrigins = [
  'https://civisynq-frontend.onrender.com',
  process.env.FRONTEND_URL,
  ...(process.env.NODE_ENV !== 'production'
    ? [
        'http://localhost:5173',
        'http://127.0.0.1:5173'
      ]
    : [])
]
  .filter(Boolean)
  .map(origin => origin.trim().replace(/\/+$/, ''));

const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests without an Origin header.
    if (!origin) {
      return callback(null, true);
    }

    const normalizedOrigin = origin.trim().replace(/\/+$/, '');

    if (allowedOrigins.includes(normalizedOrigin)) {
      return callback(null, true);
    }

    console.error('CORS blocked origin:', origin);
    return callback(null, false);
  },

  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],

  allowedHeaders: ['Content-Type', 'Authorization'],

  optionsSuccessStatus: 204
};

// Handle CORS and browser preflight requests.
app.use(cors(corsOptions));

// Security headers.
app.use(
  helmet({
    crossOriginResourcePolicy: {
      policy: 'cross-origin'
    },
    contentSecurityPolicy: false
  })
);

// Limit JSON request size.
app.use(express.json({ limit: '10kb' }));

// Serve uploaded complaint images.
app.use(
  '/uploads',
  express.static(uploadsDirectory, {
    dotfiles: 'deny',
    index: false,
    maxAge: '1d'
  })
);

// Rate limiting for authentication endpoints.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: 'Too many login attempts. Please try again after 15 minutes.'
  }
});

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: 'Too many registration attempts. Please try again later.'
  }
});

app.use('/api/auth/login', loginLimiter);
app.use('/api/auth/register', registerLimiter);

// API routes.
app.use('/api/auth', authRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/intelligence', intelligenceRoutes);

// Health-check route.
app.get('/', (req, res) => {
  res.status(200).json({
    message: 'CiviSynq Backend is Running!',
    status: 'OK'
  });
});

// Handle unknown routes.
app.use((req, res) => {
  res.status(404).json({
    message: 'The requested API endpoint was not found.'
  });
});

// Central error handler.
app.use((error, req, res, next) => {
  console.error('Server Error:', error.message);

  if (error.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({
      message: 'Image size must not exceed 5 MB.'
    });
  }

  if (error.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({
      message: 'Unexpected image upload field.'
    });
  }

  if (error.name === 'MulterError') {
    return res.status(400).json({
      message: 'Image upload failed. Please check the selected file.'
    });
  }

  if (error.message === 'Only JPG, PNG and WEBP images are allowed.') {
    return res.status(400).json({
      message: error.message
    });
  }

  if (
    error instanceof SyntaxError &&
    error.status === 400 &&
    'body' in error
  ) {
    return res.status(400).json({
      message: 'Invalid JSON request body.'
    });
  }

  res.status(error.status || 500).json({
    message:
      error.status && error.status < 500
        ? error.message
        : 'Something went wrong. Please try again.'
  });
});

// SLA escalation worker: marks overdue open complaints once and alerts the reporter.
const escalateOverdueComplaints = async () => {
  try {
    const overdue = await require('./models/Complaint').find({
      status: { $ne: 'Resolved' },
      slaDueAt: { $ne: null, $lt: new Date() },
      escalatedAt: null
    }).select('_id title reportedBy').lean();

    for (const item of overdue) {
      const updated = await require('./models/Complaint').findOneAndUpdate(
        { _id: item._id, escalatedAt: null, status: { $ne: 'Resolved' } },
        {
          $set: { escalatedAt: new Date(), escalationLevel: 1 },
          $push: {
            lifecycleHistory: {
              event: 'SLA deadline exceeded',
              details: 'The complaint passed its target response time and was automatically escalated for admin attention.',
              actorRole: 'system',
              createdAt: new Date()
            }
          }
        },
        { new: true }
      );
      if (updated) {
        await require('./models/Notification').create({
          recipient: item.reportedBy,
          complaint: item._id,
          title: 'Complaint deadline exceeded',
          message: `Your complaint "${item.title}" has passed its target response time and has been escalated for attention.`,
          status: updated.status,
          isRead: false
        });
      }
    }
    if (overdue.length) console.log(`SLA worker checked ${overdue.length} overdue complaint(s).`);
  } catch (error) {
    console.error('SLA escalation worker failed:', error.message);
  }
};

// Connect to MongoDB before accepting requests.
mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log('MongoDB Connected Successfully!');

    console.log('Allowed frontend origins:', allowedOrigins);

    app.listen(PORT, () => {
      console.log(`CiviSynq Server running on port ${PORT}`);
      escalateOverdueComplaints();
      setInterval(escalateOverdueComplaints, 15 * 60 * 1000);
    });
  })
  .catch((error) => {
    console.error('MongoDB Connection Error:', error.message);
    process.exit(1);
  });
