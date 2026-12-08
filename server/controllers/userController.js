const User = require('../models/User');
const Chat = require('../models/Chat');
const Journal = require('../models/Journal');
const Mood = require('../models/Mood');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const isMongoConnected = () => mongoose.connection.readyState === 1 && process.env.SKIP_MONGO !== 'true';

const mockUser = {
  _id: '60d21b4667d0d8992e610c85',
  id: '60d21b4667d0d8992e610c85',
  name: 'Zen User',
  email: 'user@example.com'
};

// @desc    Register user
// @route   POST /api/users/register
// @access  Public
exports.registerUser = async (req, res, next) => {
  try {
    const { name, email, password } = req.body;

    // Validate input
    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Please provide name, email and password"
      });
    }

    // Fallback if MongoDB is not connected
    if (!isMongoConnected()) {
      const mockId = '60d21b4667d0d8992e610c85';
      const secret = process.env.JWT_SECRET || 'secret';
      const token = jwt.sign({ id: mockId, name, email }, secret, { expiresIn: '30d' });

      return res.status(201).json({
        success: true,
        token,
        user: { id: mockId, name, email }
      });
    }

    // Check if user already exists
    const userExists = await User.findOne({ email });

    if (userExists) {
      return res.status(400).json({
        success: false,
        message: "User already exists"
      });
    }

    // Create new user
    const user = await User.create({
      name,
      email,
      password
    });

    // Send response with token
    sendTokenResponse(user, 201, res);

  } catch (error) {
    next(error);
  }
};

// @desc    Login user
// @route   POST /api/users/login
// @access  Public
exports.loginUser = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // Validate email & password
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Please provide an email and password"
      });
    }

    // Fallback if MongoDB is not connected
    if (!isMongoConnected()) {
      const mockId = '60d21b4667d0d8992e610c85';
      const secret = process.env.JWT_SECRET || 'secret';
      const token = jwt.sign({ id: mockId, name: email.split('@')[0] || 'Zen User', email }, secret, { expiresIn: '30d' });

      return res.status(200).json({
        success: true,
        token,
        user: { id: mockId, name: email.split('@')[0] || 'Zen User', email }
      });
    }

    // Find user by email and include password field
    const user = await User.findOne({ email }).select("+password");

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials"
      });
    }

    // Check password
    const isMatch = await user.matchPassword(password);

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials"
      });
    }

    // Login successful
    sendTokenResponse(user, 200, res);

  } catch (error) {
    next(error);
  }
};

// @desc    Get current logged in user
// @route   GET /api/users/me
// @access  Private
exports.getMe = async (req, res, next) => {
  try {
    if (!isMongoConnected()) {
      return res.status(200).json({
        success: true,
        data: req.user || mockUser
      });
    }

    const user = await User.findById(req.user.id);

    res.status(200).json({
      success: true,
      data: user || req.user || mockUser
    });

  } catch (error) {
    next(error);
  }
};

// @desc    Logout user
// @route   GET /api/users/logout
// @access  Private
exports.logout = async (req, res, next) => {
  res.status(200).json({
    success: true,
    message: "User logged out successfully"
  });
};

// @desc    Update current user's preferences (incl. chat-history opt-in/out)
// @route   PUT /api/users/me/preferences
// @access  Private
exports.updatePreferences = async (req, res, next) => {
  try {
    const { theme, notifications, emailUpdates, storeChatHistory } = req.body;

    if (!isMongoConnected()) {
      return res.status(200).json({
        success: true,
        data: { theme, notifications, emailUpdates, storeChatHistory }
      });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (theme !== undefined) user.preferences.theme = theme;
    if (notifications !== undefined) user.preferences.notifications = notifications;
    if (emailUpdates !== undefined) user.preferences.emailUpdates = emailUpdates;
    if (storeChatHistory !== undefined) user.preferences.storeChatHistory = !!storeChatHistory;

    await user.save();

    res.status(200).json({ success: true, data: user.preferences });
  } catch (error) {
    next(error);
  }
};

// @desc    Export all of the current user's data (data portability / DSAR)
// @route   GET /api/users/me/export
// @access  Private
exports.exportMyData = async (req, res, next) => {
  try {
    if (!isMongoConnected()) {
      return res.status(200).json({
        success: true,
        data: { profile: req.user, journals: [], moods: [], chats: [] }
      });
    }

    const userId = req.user.id;
    const [user, journals, moods, chat] = await Promise.all([
      User.findById(userId),
      Journal.find({ user: userId }).sort({ date: 1 }),   // decrypted via post('init')
      Mood.find({ user: userId }).sort({ date: 1 }),       // decrypted via post('init')
      Chat.findOne({ userId }),                            // decrypted via post('init')
    ]);

    const exportData = {
      exportedAt: new Date().toISOString(),
      profile: user ? {
        id: user._id,
        name: user.name,
        email: user.email,
        bio: user.bio,
        preferences: user.preferences,
        createdAt: user.createdAt,
      } : null,
      journals: journals.map(j => ({ title: j.title, content: j.content, date: j.date })),
      moods: moods.map(m => ({ mood: m.mood, notes: m.notes, tags: m.tags, activities: m.activities, date: m.date })),
      chats: chat ? chat.messages.map(m => ({ message: m.message, isUser: m.isUser, createdAt: m.createdAt })) : [],
    };

    res.setHeader('Content-Disposition', 'attachment; filename="zen-my-data.json"');
    res.status(200).json({ success: true, data: exportData });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete current user's account and ALL associated data (erasure)
// @route   DELETE /api/users/me
// @access  Private
exports.deleteAccount = async (req, res, next) => {
  try {
    if (!isMongoConnected()) {
      return res.status(200).json({
        success: true,
        message: 'Account deletion simulated (offline mode).'
      });
    }

    const userId = req.user.id;

    const [chats, journals, moods] = await Promise.all([
      Chat.deleteMany({ userId }),
      Journal.deleteMany({ user: userId }),
      Mood.deleteMany({ user: userId }),
    ]);

    await User.findByIdAndDelete(userId);

    res.status(200).json({
      success: true,
      message: 'Your account and all associated data have been permanently deleted.',
      deleted: {
        chats: chats.deletedCount,
        journals: journals.deletedCount,
        moods: moods.deletedCount,
      }
    });
  } catch (error) {
    next(error);
  }
};

// Helper function to get token from model and send response
const sendTokenResponse = (user, statusCode, res) => {
  const token = user.getSignedJwtToken();

  res.status(statusCode).json({
    success: true,
    token,
    user: {
      id: user._id,
      name: user.name,
      email: user.email
    }
  });
};