import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Container,
  Typography,
  Paper,
  Switch,
  FormControlLabel,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  TextField,
  Snackbar,
  Alert,
  CircularProgress,
} from '@mui/material';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';

const authHeader = () => {
  const token = localStorage.getItem('token');
  return { headers: { Authorization: `Bearer ${token}` } };
};

const Settings = () => {
  const navigate = useNavigate();
  const { logout } = useAuth();

  const [loading, setLoading] = useState(true);
  const [storeChatHistory, setStoreChatHistory] = useState(true);
  const [savingPref, setSavingPref] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [snack, setSnack] = useState({ open: false, message: '', severity: 'success' });
  const notify = (message, severity = 'success') => setSnack({ open: true, message, severity });

  // Load current preferences
  const loadPreferences = useCallback(async () => {
    try {
      const res = await axios.get('/api/users/me', authHeader());
      const prefs = res.data?.data?.preferences;
      if (prefs && typeof prefs.storeChatHistory === 'boolean') {
        setStoreChatHistory(prefs.storeChatHistory);
      }
    } catch (err) {
      notify('Could not load your settings.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPreferences();
  }, [loadPreferences]);

  // Toggle chat-history storage
  const handleToggleHistory = async (event) => {
    const value = event.target.checked;
    setStoreChatHistory(value); // optimistic
    setSavingPref(true);
    try {
      await axios.put('/api/users/me/preferences', { storeChatHistory: value }, authHeader());
      notify(
        value
          ? 'Chat history will now be saved.'
          : 'Chat history storage turned off. New conversations won’t be saved.'
      );
    } catch (err) {
      setStoreChatHistory(!value); // revert on failure
      notify('Could not update your preference. Please try again.', 'error');
    } finally {
      setSavingPref(false);
    }
  };

  // Export all data as a downloadable JSON file
  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await axios.get('/api/users/me/export', authHeader());
      const payload = res.data?.data ?? res.data;
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'zen-my-data.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('Your data export has been downloaded.');
    } catch (err) {
      notify('Export failed. Please try again.', 'error');
    } finally {
      setExporting(false);
    }
  };

  // Permanently delete the account and all associated data
  const handleDelete = async () => {
    setDeleting(true);
    try {
      await axios.delete('/api/users/me', authHeader());
      // Clear session and send the user back to login
      await logout();
      navigate('/login', { replace: true });
    } catch (err) {
      setDeleting(false);
      notify('Account deletion failed. Please try again.', 'error');
    }
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Container maxWidth="sm" sx={{ py: 2 }}>
      <Typography variant="h4" sx={{ fontWeight: 700, mb: 0.5 }}>
        Privacy & Data
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        Control how your personal data is stored and manage your account.
      </Typography>

      {/* Chat history preference */}
      <Paper sx={{ p: 3, mb: 3, borderRadius: 4 }}>
        <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
          Chat history
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Your conversations with the Zen assistant can contain sensitive
          personal information. When enabled, they’re encrypted and saved so you
          can continue where you left off. When disabled, new conversations are
          never stored.
        </Typography>
        <FormControlLabel
          control={
            <Switch
              checked={storeChatHistory}
              onChange={handleToggleHistory}
              disabled={savingPref}
            />
          }
          label={storeChatHistory ? 'Saving chat history' : 'Not saving chat history'}
        />
      </Paper>

      {/* Data export */}
      <Paper sx={{ p: 3, mb: 3, borderRadius: 4 }}>
        <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
          Export my data
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Download a copy of everything stored about you — your profile, journal
          entries, mood logs and chat history — as a JSON file.
        </Typography>
        <Button
          variant="outlined"
          onClick={handleExport}
          disabled={exporting}
          startIcon={exporting ? <CircularProgress size={18} /> : null}
        >
          {exporting ? 'Preparing…' : 'Download my data'}
        </Button>
      </Paper>

      {/* Danger zone */}
      <Paper
        sx={{
          p: 3,
          borderRadius: 4,
          border: '1px solid',
          borderColor: 'error.main',
        }}
      >
        <Typography variant="h6" sx={{ fontWeight: 600, mb: 1, color: 'error.main' }}>
          Delete my account
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Permanently delete your account and all associated data — journals,
          mood logs and chat history. This cannot be undone.
        </Typography>
        <Button color="error" variant="contained" onClick={() => setDeleteOpen(true)}>
          Delete account
        </Button>
      </Paper>

      {/* Delete confirmation dialog */}
      <Dialog open={deleteOpen} onClose={() => !deleting && setDeleteOpen(false)}>
        <DialogTitle>Delete your account?</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 2 }}>
            This permanently erases your account and every journal entry, mood log
            and conversation. This action cannot be undone. Type{' '}
            <strong>DELETE</strong> to confirm.
          </DialogContentText>
          <TextField
            autoFocus
            fullWidth
            size="small"
            placeholder="DELETE"
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
            disabled={deleting}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleteOpen(false)} disabled={deleting}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={handleDelete}
            disabled={deleting || deleteConfirm !== 'DELETE'}
            startIcon={deleting ? <CircularProgress size={18} color="inherit" /> : null}
          >
            {deleting ? 'Deleting…' : 'Permanently delete'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={snack.open}
        autoHideDuration={4000}
        onClose={() => setSnack((s) => ({ ...s, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          severity={snack.severity}
          onClose={() => setSnack((s) => ({ ...s, open: false }))}
          variant="filled"
        >
          {snack.message}
        </Alert>
      </Snackbar>
    </Container>
  );
};

export default Settings;
