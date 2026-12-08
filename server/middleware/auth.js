const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');

// Protect routes
exports.protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    // Set token from Bearer token in header
    token = req.headers.authorization.split(' ')[1];
  }

  // Make sure token exists
  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Not authorized to access this route'
    });
  }

  try {
    const secret = process.env.JWT_SECRET || 'secret';
    const decoded = jwt.verify(token, secret);

    // If Mongo is connected, the token must map to a real, existing user.
    if (mongoose.connection.readyState === 1 && process.env.SKIP_MONGO !== 'true') {
      try {
        const user = await User.findById(decoded.id);
        if (user) {
          req.user = user;
          return next();
        }
        // User no longer exists (e.g. account deleted) — reject the token.
        return res.status(401).json({
          success: false,
          message: 'Not authorized to access this route'
        });
      } catch (dbErr) {
        console.warn('MongoDB query warning in auth middleware, using decoded token details.');
      }
    }

    // Fallback user object only when Mongo is skipped or offline
    req.user = {
      id: decoded.id || '60d21b4667d0d8992e610c85',
      _id: decoded.id || '60d21b4667d0d8992e610c85',
      name: decoded.name || 'Zen User',
      email: decoded.email || 'user@example.com'
    };

    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Not authorized to access this route'
    });
  }
};
 