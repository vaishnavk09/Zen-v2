const User = require('../models/User');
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