
const express = require('express');
const mongoose = require('mongoose');
const { Readable } = require('stream');

const Complaint = require('../models/Complaint');
const Notification = require('../models/Notification');
const authMiddleware = require('../middleware/authMiddleware');
const upload = require('../middleware/uploadMiddleware');
const cloudinary = require('../config/cloudinary');

const router = express.Router();

const allowedCategories = [
  'Garbage',
  'Road Damage',
  'Electricity',
  'Water Supply',
  'Drainage',
  'Other'
];

const normalizeCategory = (value) => {
  const category = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');

  const categoryAliases = {
    garbage: 'Garbage',
    road: 'Road Damage',
    'road damage': 'Road Damage',
    electricity: 'Electricity',
    streetlight: 'Electricity',
    'street light': 'Electricity',
    'street lighting': 'Electricity',
    'water supply': 'Water Supply',
    drainage: 'Drainage',
    other: 'Other'
  };

  return categoryAliases[category] || null;
};

const validId = (id) => mongoose.isValidObjectId(id);

// Upload image buffer to Cloudinary.
const uploadToCloudinary = (buffer) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: 'civisynq/complaints',
        resource_type: 'image'
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );

    Readable.from([buffer]).pipe(uploadStream);
  });
};

// Extract a Cloudinary public ID only from a Cloudinary image URL.
const getCloudinaryPublicId = (imageUrl) => {
  try {
    if (!imageUrl || typeof imageUrl !== 'string') return null;

    const parsedUrl = new URL(imageUrl);

    if (
      parsedUrl.hostname !== 'res.cloudinary.com' ||
      !parsedUrl.pathname.includes('/image/upload/')
    ) {
      return null;
    }

    const uploadPath = parsedUrl.pathname.split('/image/upload/')[1];

    if (!uploadPath) return null;

    const pathParts = uploadPath.split('/');

    // Remove the Cloudinary version segment, if present.
    if (/^v\d+$/.test(pathParts[0])) {
      pathParts.shift();
    }

    const publicId = pathParts.join('/').replace(/\.[^/.]+$/, '');

    return publicId || null;
  } catch (error) {
    return null;
  }
};

// Delete only images belonging to this Cloudinary account.
const deleteCloudinaryImages = async (imageUrls = []) => {
  const publicIds = [
    ...new Set(
      imageUrls
        .map(getCloudinaryPublicId)
        .filter(Boolean)
    )
  ];

  for (const publicId of publicIds) {
    try {
      await cloudinary.uploader.destroy(publicId, {
        resource_type: 'image'
      });
    } catch (error) {
      console.error(
        `Cloudinary image cleanup failed for ${publicId}:`,
        error.message
      );
    }
  }
};

// Approximate distance between two GPS coordinates in metres.
const distanceMetres = (aLat, aLng, bLat, bLng) => {
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) *
      Math.cos(toRad(bLat)) *
      Math.sin(dLng / 2) ** 2;

  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const normalizedText = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();


// Citizens can check likely duplicates before submitting.
router.post('/check-duplicates', authMiddleware, async (req, res) => {
  try {
    if (req.user.role !== 'citizen') {
      return res.status(403).json({
        message: 'Only citizens can check similar complaints.'
      });
    }

    const category = normalizeCategory(req.body.category);
    const title = normalizedText(req.body.title);
    const description = normalizedText(req.body.description);
    const location = normalizedText(req.body.location);
    const lat = Number(req.body.latitude);
    const lng = Number(req.body.longitude);

    if (!category || !title || !location) {
      return res.status(400).json({
        message: 'Enter a title, category and location first.'
      });
    }

    const candidates = await Complaint.find({
      category,
      duplicateOf: null,
      status: { $ne: 'Resolved' }
    })
      .select(
        'title category description location latitude longitude status createdAt reportedBy supportedBy duplicateReviewStatus'
      )
      .populate('reportedBy', 'fullName')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const matches = candidates
      .map((item) => {
        const samePlaceText =
          normalizedText(item.location) === location ||
          normalizedText(item.location).includes(location) ||
          location.includes(normalizedText(item.location));

        const hasCoordinates =
          Number.isFinite(lat) &&
          Number.isFinite(lng) &&
          item.latitude != null &&
          item.longitude != null;

        const distance = hasCoordinates
          ? distanceMetres(lat, lng, item.latitude, item.longitude)
          : null;

        const sameWords = title
          .split(' ')
          .filter(
            (word) =>
              word.length > 3 &&
              normalizedText(item.title + ' ' + item.description).includes(word)
          ).length;

        const likely =
          (distance !== null && distance <= 300) || samePlaceText;

        const textScore = title.split(' ').length
          ? sameWords / title.split(' ').length
          : 0;

        return {
          ...item,
          distanceMetres: distance === null ? null : Math.round(distance),
          similarityScore: Math.round(textScore * 100),
          matchReason:
            distance !== null && distance <= 300
              ? 'Within 300 metres'
              : 'Similar location text',
          _likely: likely && textScore >= 0.25
        };
      })
      .filter((item) => item._likely)
      .map(({ _likely, ...item }) => item)
      .slice(0, 8);

    return res.json({
      matches,
      note: 'These are possible matches only. Review them before deciding whether to support an existing report or submit a separate issue.'
    });
  } catch (error) {
    console.error('Duplicate check error:', error);

    return res.status(500).json({
      message: 'Unable to check similar complaints.'
    });
  }
});


// Create a new complaint.
router.post('/', authMiddleware, upload.single('image'), async (req, res) => {
  let uploadedImage = null;

  try {
    if (req.user.role !== 'citizen') {
      return res.status(403).json({
        message: 'Only citizens can report complaints.'
      });
    }

    const {
      title,
      category,
      description,
      location,
      severityLevel,
      affectedPeopleEstimate,
      latitude,
      longitude
    } = req.body;

    if (!title || !category || !description || !location) {
      return res.status(400).json({
        message: 'Please provide all required complaint details.'
      });
    }

    const cleanTitle = title.trim();
    const cleanCategory = category.trim();
    const cleanDescription = description.trim();
    const cleanLocation = location.trim();

    if (
      !cleanTitle ||
      !cleanCategory ||
      !cleanDescription ||
      !cleanLocation
    ) {
      return res.status(400).json({
        message: 'Complaint fields cannot be empty.'
      });
    }

    if (!allowedCategories.includes(cleanCategory)) {
      return res.status(400).json({
        message: 'Invalid complaint category.'
      });
    }

    if (cleanTitle.length > 120) {
      return res.status(400).json({
        message: 'Title cannot exceed 120 characters.'
      });
    }

    if (cleanDescription.length > 3000) {
      return res.status(400).json({
        message: 'Description cannot exceed 3000 characters.'
      });
    }

    if (cleanLocation.length > 250) {
      return res.status(400).json({
        message: 'Location cannot exceed 250 characters.'
      });
    }

    let parsedLatitude;
    let parsedLongitude;

    if (
      (latitude !== undefined && latitude !== '') ||
      (longitude !== undefined && longitude !== '')
    ) {
      parsedLatitude = Number(latitude);
      parsedLongitude = Number(longitude);

      if (
        latitude === undefined ||
        latitude === '' ||
        longitude === undefined ||
        longitude === '' ||
        !Number.isFinite(parsedLatitude) ||
        !Number.isFinite(parsedLongitude) ||
        parsedLatitude < -90 ||
        parsedLatitude > 90 ||
        parsedLongitude < -180 ||
        parsedLongitude > 180
      ) {
        return res.status(400).json({
          message: 'Please provide valid latitude and longitude.'
        });
      }
    }

    if (!req.file) {
      return res.status(400).json({
        message: 'Upload a before-repair photo so the issue can be compared with repair evidence later.'
      });
    }

    uploadedImage = await uploadToCloudinary(req.file.buffer);

    const complaint = new Complaint({
      title: cleanTitle,
      category: cleanCategory,
      description: cleanDescription,
      location: cleanLocation,
      severityLevel: [
        'Low',
        'Moderate',
        'High',
        'Critical'
      ].includes(severityLevel)
        ? severityLevel
        : 'Moderate',
      affectedPeopleEstimate: Math.max(
        1,
        Math.min(100000, Number(affectedPeopleEstimate) || 1)
      ),
      latitude: parsedLatitude,
      longitude: parsedLongitude,
      image: uploadedImage ? uploadedImage.secure_url : '',
      beforeImage: uploadedImage ? uploadedImage.secure_url : '',
      reportedBy: req.user.id,
      department: ({
        Garbage: 'Sanitation',
        'Road Damage': 'Road Maintenance',
        Electricity: 'Electricity',
        'Water Supply': 'Water Supply',
        Drainage: 'Drainage',
        Other: 'General Civic Services'
      })[cleanCategory],
      slaDueAt: new Date(
        Date.now() +
          ({
            Electricity: 12,
            'Water Supply': 24,
            Drainage: 24,
            Garbage: 24,
            'Road Damage': 72,
            Other: 72
          })[cleanCategory] *
            60 *
            60 *
            1000
      ),
      lifecycleHistory: [
        {
          event: 'Complaint submitted',
          details: 'Citizen submitted the issue with its original evidence.',
          actor: req.user.id,
          actorRole: 'citizen'
        }
      ]
    });

    // Civic Memory: count earlier reports of the same category at this location.
    const earlier = await Complaint.find({
      category: cleanCategory,
      duplicateOf: null,
      _id: { $ne: complaint._id }
    })
      .select('status createdAt title location latitude longitude')
      .lean();

    const related = earlier.filter((item) => {
      const sameText =
        normalizedText(item.location) === normalizedText(cleanLocation);

      const hasCoords =
        parsedLatitude !== undefined &&
        parsedLongitude !== undefined &&
        item.latitude != null &&
        item.longitude != null;

      const nearby =
        hasCoords &&
        distanceMetres(
          parsedLatitude,
          parsedLongitude,
          item.latitude,
          item.longitude
        ) <= 300;

      return sameText || nearby;
    });

    complaint.recurrenceCount = related.length;

    complaint.recurrenceHistory = related.map((item) => ({
      complaint: item._id,
      status: item.status,
      reportedAt: item.createdAt
    }));

    if (related.some((item) => item.status !== 'Resolved')) {
      complaint.duplicateReviewStatus = 'Pending Review';
    }

    if (related.length) {
      complaint.lifecycleHistory.push({
        event: 'Recurring issue detected',
        details: `${related.length} earlier report(s) were found for this category and location.`,
        actorRole: 'system'
      });
    }

    await complaint.save();

    // Notify citizens who previously reported or supported issues within 3 km.
    if (
      parsedLatitude !== undefined &&
      parsedLongitude !== undefined
    ) {
      try {
        const nearbyReports = await Complaint.find({
          _id: { $ne: complaint._id },
          duplicateOf: null,
          latitude: { $ne: null },
          longitude: { $ne: null }
        })
          .select('reportedBy supportedBy latitude longitude')
          .limit(500)
          .lean();

        const recipients = new Set();

        for (const report of nearbyReports) {
          const metres = distanceMetres(
            parsedLatitude,
            parsedLongitude,
            report.latitude,
            report.longitude
          );

          if (metres <= 3000) {
            if (report.reportedBy) {
              recipients.add(String(report.reportedBy));
            }

            for (const supporter of report.supportedBy || []) {
              recipients.add(String(supporter));
            }
          }
        }

        recipients.delete(String(req.user.id));

        const alerts = [...recipients].slice(0, 50).map((recipient) => ({
          recipient,
          complaint: complaint._id,
          title: 'New civic issue reported near your area',
          message: `${cleanCategory} issue reported near ${cleanLocation}. Open CiviSynq to view the location and details.`,
          status: 'Pending',
          isRead: false
        }));

        if (alerts.length) {
          await Notification.insertMany(alerts);
        }
      } catch (alertError) {
        console.error(
          'Nearby civic alert delivery failed:',
          alertError.message
        );
      }
    }

    return res.status(201).json({
      message: 'Complaint submitted successfully.',
      complaint
    });
  } catch (error) {
    if (uploadedImage?.public_id) {
      try {
        await cloudinary.uploader.destroy(uploadedImage.public_id);
      } catch (cleanupError) {
        console.error(
          'Cloudinary cleanup failed:',
          cleanupError.message
        );
      }
    }

    console.error('Complaint creation error:', error);

    return res.status(500).json({
      message: 'Unable to submit complaint. Please try again.'
    });
  }
});


// Get complaints submitted by logged-in citizen.
router.get('/my-complaints', authMiddleware, async (req, res) => {
  try {
    if (req.user.role !== 'citizen') {
      return res.status(403).json({
        message: 'Only citizens can access their complaints.'
      });
    }

    const complaints = await Complaint.find({
      reportedBy: req.user.id
    }).sort({ createdAt: -1 });

    return res.status(200).json({ complaints });
  } catch (error) {
    console.error('Fetch complaints error:', error);

    return res.status(500).json({
      message: 'Unable to fetch complaints.'
    });
  }
});


// EDIT A COMPLAINT.
// Citizens can edit only their own Pending complaints.
router.put('/:id', authMiddleware, upload.single('image'), async (req, res) => {
  let uploadedImage = null;

  try {
    if (req.user.role !== 'citizen') {
      return res.status(403).json({
        message: 'Only citizens can edit complaints.'
      });
    }

    if (!validId(req.params.id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID.'
      });
    }

    const complaint = await Complaint.findById(req.params.id);

    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found.'
      });
    }

    if (String(complaint.reportedBy) !== String(req.user.id)) {
      return res.status(403).json({
        message: 'You can edit only your own complaints.'
      });
    }

    if (complaint.status !== 'Pending') {
      return res.status(403).json({
        message: 'Only Pending complaints can be edited. This complaint is already being processed or resolved.'
      });
    }

    const {
      title,
      category,
      description,
      location,
      severityLevel,
      affectedPeopleEstimate,
      latitude,
      longitude
    } = req.body;

    const cleanTitle = String(title || '').trim();
    const cleanCategory = String(category || '').trim();
    const cleanDescription = String(description || '').trim();
    const cleanLocation = String(location || '').trim();

    if (
      !cleanTitle ||
      !cleanCategory ||
      !cleanDescription ||
      !cleanLocation
    ) {
      return res.status(400).json({
        message: 'Please provide all required complaint details.'
      });
    }

    if (!allowedCategories.includes(cleanCategory)) {
      return res.status(400).json({
        message: 'Invalid complaint category.'
      });
    }

    if (cleanTitle.length > 120) {
      return res.status(400).json({
        message: 'Title cannot exceed 120 characters.'
      });
    }

    if (cleanDescription.length > 3000) {
      return res.status(400).json({
        message: 'Description cannot exceed 3000 characters.'
      });
    }

    if (cleanLocation.length > 250) {
      return res.status(400).json({
        message: 'Location cannot exceed 250 characters.'
      });
    }

    let parsedLatitude = complaint.latitude;
    let parsedLongitude = complaint.longitude;

    const coordinatesProvided =
      latitude !== undefined ||
      longitude !== undefined;

    if (coordinatesProvided) {
      if (latitude === '' && longitude === '') {
        parsedLatitude = undefined;
        parsedLongitude = undefined;
      } else {
        parsedLatitude = Number(latitude);
        parsedLongitude = Number(longitude);

        if (
          latitude === undefined ||
          latitude === '' ||
          longitude === undefined ||
          longitude === '' ||
          !Number.isFinite(parsedLatitude) ||
          !Number.isFinite(parsedLongitude) ||
          parsedLatitude < -90 ||
          parsedLatitude > 90 ||
          parsedLongitude < -180 ||
          parsedLongitude > 180
        ) {
          return res.status(400).json({
            message: 'Please provide valid latitude and longitude.'
          });
        }
      }
    }

    const oldImageUrls = [
      complaint.image,
      complaint.beforeImage
    ].filter(Boolean);

    if (req.file) {
      uploadedImage = await uploadToCloudinary(req.file.buffer);

      complaint.image = uploadedImage.secure_url;
      complaint.beforeImage = uploadedImage.secure_url;
    }

    const previousCategory = complaint.category;
    const previousLocation = complaint.location;

    complaint.title = cleanTitle;
    complaint.category = cleanCategory;
    complaint.description = cleanDescription;
    complaint.location = cleanLocation;

    if (
      ['Low', 'Moderate', 'High', 'Critical'].includes(severityLevel)
    ) {
      complaint.severityLevel = severityLevel;
    }

    if (affectedPeopleEstimate !== undefined) {
      const affected = Number(affectedPeopleEstimate);

      if (
        !Number.isFinite(affected) ||
        affected < 1 ||
        affected > 100000
      ) {
        return res.status(400).json({
          message: 'Affected people estimate must be between 1 and 100000.'
        });
      }

      complaint.affectedPeopleEstimate = affected;
    }

    complaint.latitude = parsedLatitude;
    complaint.longitude = parsedLongitude;

    complaint.department = ({
      Garbage: 'Sanitation',
      'Road Damage': 'Road Maintenance',
      Electricity: 'Electricity',
      'Water Supply': 'Water Supply',
      Drainage: 'Drainage',
      Other: 'General Civic Services'
    })[cleanCategory];

    if (!Array.isArray(complaint.lifecycleHistory)) {
      complaint.lifecycleHistory = [];
    }

    complaint.lifecycleHistory.push({
      event: 'Complaint edited',
      details: 'The citizen updated the complaint details while its status was Pending.',
      actor: req.user.id,
      actorRole: 'citizen'
    });

    await complaint.save();

    // Remove the previous image only after the database update succeeds.
    if (uploadedImage) {
      await deleteCloudinaryImages(oldImageUrls);
    }

    return res.status(200).json({
      message: 'Complaint updated successfully.',
      complaint
    });
  } catch (error) {
    // If the new image was uploaded but saving failed, clean up that upload.
    if (uploadedImage?.public_id) {
      try {
        await cloudinary.uploader.destroy(uploadedImage.public_id, {
          resource_type: 'image'
        });
      } catch (cleanupError) {
        console.error(
          'New image cleanup failed:',
          cleanupError.message
        );
      }
    }

    console.error('Edit complaint error:', error);

    return res.status(500).json({
      message: 'Unable to update complaint. Please try again.'
    });
  }
});


// DELETE A COMPLAINT.
// Citizen: own complaint and Pending status only.
// Admin: any complaint, regardless of owner or status.
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    if (!['citizen', 'admin'].includes(req.user.role)) {
      return res.status(403).json({
        message: 'You are not allowed to delete complaints.'
      });
    }

    if (!validId(req.params.id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID.'
      });
    }

    const complaint = await Complaint.findById(req.params.id);

    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found.'
      });
    }

    const isAdmin = req.user.role === 'admin';

    if (!isAdmin) {
      const isOwner =
        String(complaint.reportedBy) === String(req.user.id);

      if (!isOwner) {
        return res.status(403).json({
          message: 'You can delete only your own complaints.'
        });
      }

      if (complaint.status !== 'Pending') {
        return res.status(403).json({
          message: 'Only Pending complaints can be deleted. This complaint is already being processed or resolved.'
        });
      }
    }

    const imageUrls = [
      complaint.image,
      complaint.beforeImage,
      complaint.afterImage
    ].filter(Boolean);

    await complaint.deleteOne();

    // Clean up associated Cloudinary images after deleting the complaint.
    await deleteCloudinaryImages(imageUrls);

    return res.status(200).json({
      message: isAdmin
        ? 'Complaint deleted successfully by admin.'
        : 'Your complaint has been deleted successfully.',
      complaintId: req.params.id
    });
  } catch (error) {
    console.error('Delete complaint error:', error);

    return res.status(500).json({
      message: 'Unable to delete complaint. Please try again.'
    });
  }
});


// Support a complaint: I face this too.
router.put('/:id/support', authMiddleware, async (req, res) => {
  try {
    if (req.user.role !== 'citizen') {
      return res.status(403).json({
        message: 'Only citizens can support complaints.'
      });
    }

    if (!validId(req.params.id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID.'
      });
    }

    const complaint = await Complaint.findByIdAndUpdate(
      req.params.id,
      {
        $addToSet: {
          supportedBy: req.user.id
        }
      },
      { new: true }
    );

    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found.'
      });
    }

    return res.status(200).json({
      message: 'You have supported this complaint.',
      supportCount: complaint.supportedBy.length,
      hasSupported: true
    });
  } catch (error) {
    console.error('Support complaint error:', error);

    return res.status(500).json({
      message: 'Unable to support this complaint.'
    });
  }
});


// Remove support from a complaint.
router.delete('/:id/support', authMiddleware, async (req, res) => {
  try {
    if (req.user.role !== 'citizen') {
      return res.status(403).json({
        message: 'Only citizens can remove their support.'
      });
    }

    if (!validId(req.params.id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID.'
      });
    }

    const complaint = await Complaint.findByIdAndUpdate(
      req.params.id,
      {
        $pull: {
          supportedBy: req.user.id
        }
      },
      { new: true }
    );

    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found.'
      });
    }

    return res.status(200).json({
      message: 'Your support has been removed.',
      supportCount: complaint.supportedBy.length,
      hasSupported: false
    });
  } catch (error) {
    console.error('Remove support error:', error);

    return res.status(500).json({
      message: 'Unable to remove your support.'
    });
  }
});


// Add a comment to a complaint.
router.post('/:id/comments', authMiddleware, async (req, res) => {
  try {
    if (req.user.role !== 'citizen') {
      return res.status(403).json({
        message: 'Only citizens can comment on complaints.'
      });
    }

    if (!validId(req.params.id)) {
      return res.status(400).json({
        message: 'Invalid complaint ID.'
      });
    }

    const text = String(req.body.text || '').trim();

    if (!text) {
      return res.status(400).json({
        message: 'Comment cannot be empty.'
      });
    }

    if (text.length > 1000) {
      return res.status(400).json({
        message: 'Comment cannot exceed 1000 characters.'
      });
    }

    const complaint = await Complaint.findById(req.params.id);

    if (!complaint) {
      return res.status(404).json({
        message: 'Complaint not found.'
      });
    }

    complaint.comments.push({
      text,
      author: req.user.id
    });

    await complaint.save();

    const newComment =
      complaint.comments[complaint.comments.length - 1];

    await complaint.populate({
      path: 'comments.author',
      select: 'fullName'
    });

    const populatedComment = complaint.comments.id(newComment._id);

    return res.status(201).json({
      message: 'Comment added successfully.',
      comment: populatedComment
    });
  } catch (error) {
    console.error('Add comment error:', error);

    return res.status(500).json({
      message: 'Unable to add comment.'
    });
  }
});


// Delete a comment: owner or admin only.
router.delete(
  '/:id/comments/:commentId',
  authMiddleware,
  async (req, res) => {
    try {
      if (
        !validId(req.params.id) ||
        !validId(req.params.commentId)
      ) {
        return res.status(400).json({
          message: 'Invalid complaint or comment ID.'
        });
      }

      if (!['citizen', 'admin'].includes(req.user.role)) {
        return res.status(403).json({
          message: 'You are not allowed to delete comments.'
        });
      }

      const complaint = await Complaint.findById(req.params.id);

      if (!complaint) {
        return res.status(404).json({
          message: 'Complaint not found.'
        });
      }

      const comment = complaint.comments.id(req.params.commentId);

      if (!comment) {
        return res.status(404).json({
          message: 'Comment not found.'
        });
      }

      const isAdmin = req.user.role === 'admin';

      const isCommentOwner =
        String(comment.author) === String(req.user.id);

      if (!isAdmin && !isCommentOwner) {
        return res.status(403).json({
          message: 'You can delete only your own comments.'
        });
      }

      comment.deleteOne();
      await complaint.save();

      return res.status(200).json({
        message: 'Comment deleted successfully.',
        commentId: req.params.commentId
      });
    } catch (error) {
      console.error('Delete comment error:', error);

      return res.status(500).json({
        message: 'Unable to delete comment.'
      });
    }
  }
);


// Get all community complaints and category priority ranking.
router.get('/community/all', authMiddleware, async (req, res) => {
  try {
    if (req.user.role !== 'citizen') {
      return res.status(403).json({
        message: 'Only citizens can access community complaints.'
      });
    }

    const complaints = await Complaint.find({})
      .select(
        'title category description location latitude longitude image beforeImage status createdAt updatedAt reportedBy supportedBy comments duplicateOf duplicateComplaints duplicateReviewStatus recurrenceCount recurrenceHistory statusHistory afterImage afterImageUploadedAt verificationStatus resolutionVotes lifecycleHistory department assignedStaff ward slaDueAt escalatedAt'
      )
      .populate('reportedBy', 'fullName')
      .populate('comments.author', 'fullName')
      .sort({ createdAt: -1 })
      .lean();

    const countMap = {};

    allowedCategories.forEach((category) => {
      countMap[category] = 0;
    });

    complaints.forEach((complaint) => {
      const normalizedCategory = normalizeCategory(complaint.category);

      if (normalizedCategory) {
        countMap[normalizedCategory] += 1;
      }
    });

    const categoryRanking = allowedCategories
      .map((category) => ({
        category,
        count: countMap[category]
      }))
      .sort((a, b) => {
        if (b.count !== a.count) {
          return b.count - a.count;
        }

        return a.category.localeCompare(b.category);
      })
      .map((item, index) => ({
        ...item,
        priority: index + 1
      }));

    const currentUserId = req.user.id.toString();

    const communityComplaints = complaints
      .filter((complaint) => !complaint.duplicateOf)
      .map((complaint) => {
        const supporters = complaint.supportedBy || [];

        return {
          ...complaint,
          supportCount: supporters.length,
          hasSupported: supporters.some(
            (userId) => userId.toString() === currentUserId
          ),
          comments: complaint.comments || []
        };
      });

    return res.status(200).json({
      message: 'Community complaints fetched successfully.',
      totalComplaints: communityComplaints.length,
      complaints: communityComplaints,
      categoryRanking
    });
  } catch (error) {
    console.error('Community complaints error:', error);

    return res.status(500).json({
      message: 'Unable to fetch community complaints.'
    });
  }
});

module.exports = router;
