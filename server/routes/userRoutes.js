const express = require('express');
const {
  registerUser,
  loginUser,
  getMe,
  logout,
  updatePreferences,
  exportMyData,
  deleteAccount
} = require('../controllers/userController');
const { protect } = require('../middleware/auth');

const router = express.Router();

router.post('/register', registerUser);
router.post('/login', loginUser);
router.get('/me', protect, getMe);
router.get('/logout', protect, logout);
router.put('/me/preferences', protect, updatePreferences);
router.get('/me/export', protect, exportMyData);
router.delete('/me', protect, deleteAccount);

module.exports = router; 