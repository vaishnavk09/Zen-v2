import React, { useState, useEffect } from 'react';
import {
  SentimentVerySatisfied,
  SentimentSatisfiedAlt,
  SentimentNeutral,
  SentimentDissatisfied,
  SentimentVeryDissatisfied,
} from '@mui/icons-material';
import { 
  Box, 
  Typography, 
  TextField, 
  Button, 
  Card, 
  CardContent, 
  Grid, 
  Chip,
  Slider,
  IconButton,
  InputAdornment,
  CircularProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Alert
} from '@mui/material';
import { 
  Save as SaveIcon,
  ArrowBack as BackIcon,
  Add as AddIcon,
  Favorite as HeartIcon,
  LocalOffer as TagIcon,
  Close as CloseIcon
} from '@mui/icons-material';
import { motion } from 'framer-motion';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { format } from 'date-fns';
import { useTheme } from '../context/ThemeContext';
import { NotebookPen } from 'lucide-react';

const JournalForm = ({ isEditing = false }) => {
  const { darkMode } = useTheme();
  const navigate = useNavigate();
  const { id } = useParams();
  
  const [loading, setLoading] = useState(isEditing);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [mood, setMood] = useState(5);
  const [tags, setTags] = useState([]);
  const [newTag, setNewTag] = useState('');
  const [tagDialogOpen, setTagDialogOpen] = useState(false);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [formChanged, setFormChanged] = useState(false);
  const [saveError, setSaveError] = useState('');
  
  // Fetch journal entry if editing
  useEffect(() => {
    if (isEditing && id) {
      fetchJournalEntry();
    }
  }, [isEditing, id]);
  
  // Track form changes
  useEffect(() => {
    if (!loading) {
      setFormChanged(true);
    }
  }, [title, content, mood, tags]);
  
  // Fetch journal entry from API
  const fetchJournalEntry = async () => {
    try {
      setLoading(true);
      
      // Get token from localStorage
      const token = localStorage.getItem('token');
      
      if (!token) {
        console.error('No auth token found');
        return;
      }
      
      const response = await axios.get(`/api/journal/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      
      const entry = response.data?.data || response.data;
      
      setTitle(entry.title || '');
      setContent(entry.content || '');
      setMood(entry.mood || 5);
      setTags(entry.tags || []);
      
    } catch (error) {
      console.error('Error fetching journal entry:', error);
    } finally {
      setLoading(false);
      setFormChanged(false);
    }
  };
  
  // Save journal entry
  const saveJournalEntry = async () => {
    if (!content.trim()) {
      setSaveError('Please write something in your journal entry before saving.');
      return;
    }

    try {
      setSaving(true);
      setSaveError('');
      
      // Get token from localStorage
      const token = localStorage.getItem('token');
      
      if (!token) {
        setSaveError('Your session has expired. Please login again.');
        return;
      }
      
      const fallbackTitle = `Journal Entry - ${format(new Date(), 'MMMM d, yyyy')}`;
      const entryData = {
        // Backend requires title; use generated title when user leaves it blank.
        title: title.trim() || fallbackTitle,
        content: content.trim(),
        mood,
        tags: tags.filter(Boolean)
      };
      
      if (isEditing) {
        await axios.put(`/api/journal/${id}`, entryData, {
          headers: { Authorization: `Bearer ${token}` }
        });
      } else {
        await axios.post('/api/journal', entryData, {
          headers: { Authorization: `Bearer ${token}` }
        });
      }
      
      setFormChanged(false);
      navigate('/journal');
      
    } catch (error) {
      console.error('Error saving journal entry:', error);
      setSaveError(
        error.response?.data?.message ||
        'Unable to save your entry right now. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };
  
  // Handle tag input change
  const handleTagInputChange = (e) => {
    setNewTag(e.target.value);
  };
  
  // Add tag
  const addTag = () => {
    const trimmedTag = newTag.trim();
    
    if (trimmedTag && !tags.includes(trimmedTag)) {
      setTags([...tags, trimmedTag]);
      setNewTag('');
    }
    
    setTagDialogOpen(false);
  };
  
  // Remove tag
  const removeTag = (tagToRemove) => {
    setTags(tags.filter(tag => tag !== tagToRemove));
  };
  
  // Handle back button click
  const handleBackClick = () => {
    if (formChanged) {
      setDiscardDialogOpen(true);
    } else {
      navigate('/journal');
    }
  };
  
  // Get mood icon based on value
  const getMoodIcon = (value, sx = {}) => {
    const style = { fontSize: '2.6rem', ...sx };
    if (value >= 8) return <SentimentVerySatisfied sx={style} />;
    if (value >= 6) return <SentimentSatisfiedAlt sx={style} />;
    if (value >= 4) return <SentimentNeutral sx={style} />;
    if (value >= 2) return <SentimentDissatisfied sx={style} />;
    return <SentimentVeryDissatisfied sx={style} />;
  };
  
  // Get mood label based on value
  const getMoodLabel = (value) => {
    if (value >= 8) return 'Great';
    if (value >= 6) return 'Good';
    if (value >= 4) return 'Neutral';
    if (value >= 2) return 'Not Good';
    return 'Bad';
  };
  
  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '80vh' }}>
        <CircularProgress />
      </Box>
    );
  }
  
  return (
    <Box sx={{ py: 3 }}>
      {/* Header */}
      <Box 
        sx={{ 
          display: 'flex', 
          justifyContent: 'space-between', 
          alignItems: 'center', 
          mb: 4 
        }}
        component={motion.div}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center' }}>
          <IconButton 
            onClick={handleBackClick}
            sx={{ mr: 2 }}
          >
            <BackIcon />
          </IconButton>
          <Box>
            <Chip icon={<NotebookPen size={16} />} label={isEditing ? 'Update Reflection' : 'Fresh Reflection'} size="small" sx={{ mb: 1 }} />
            <Typography variant="h4" className="zen-feature-title">
              {isEditing ? 'Edit Journal Entry' : 'New Journal Entry'}
            </Typography>
          </Box>
        </Box>
        <Button
          variant="contained"
          color="primary"
          startIcon={<SaveIcon />}
          onClick={saveJournalEntry}
          disabled={saving || !content.trim()}
          sx={{ px: 3 }}
        >
          {saving ? 'Saving...' : 'Save'}
        </Button>
      </Box>

      {saveError && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {saveError}
        </Alert>
      )}
      
      {/* Form */}
      <Grid 
        container 
        spacing={3}
        component={motion.div}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.1 }}
      >
        <Grid item xs={12} md={8}>
          <Card className="zen-feature-card" elevation={3} sx={{ borderRadius: 3, overflow: 'hidden' }}>
            <CardContent sx={{ p: 3 }}>
              <TextField
                fullWidth
                label="Title (Optional)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                variant="outlined"
                placeholder="Give your entry a title..."
                sx={{ mb: 3 }}
              />
              
              <TextField
                fullWidth
                label="Journal Entry"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                variant="outlined"
                multiline
                rows={12}
                placeholder="Write your thoughts, feelings, and experiences here..."
                sx={{ mb: 3 }}
              />
              
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {tags.map((tag) => (
                  <Chip
                    key={tag}
                    label={tag}
                    onDelete={() => removeTag(tag)}
                    color="primary"
                    size="small"
                    icon={<TagIcon fontSize="small" />}
                  />
                ))}
                <Chip
                  icon={<AddIcon />}
                  label="Add Tag"
                  onClick={() => setTagDialogOpen(true)}
                  variant="outlined"
                  size="small"
                />
              </Box>
            </CardContent>
          </Card>
        </Grid>
        
        <Grid item xs={12} md={4}>
          <Card className="zen-feature-card" elevation={3} sx={{ borderRadius: 3, overflow: 'hidden', mb: 3 }}>
            <CardContent sx={{ p: 3 }}>
              <Typography variant="h6" gutterBottom>
                How are you feeling today?
              </Typography>
              
              <Box sx={{ display: 'flex', justifyContent: 'center', mb: 2 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', color: 'primary.main' }}>
                  {getMoodIcon(mood)}
                </Box>
              </Box>
              
              <Box sx={{ px: 2 }}>
                <Slider
                  value={mood}
                  onChange={(e, newValue) => setMood(newValue)}
                  min={1}
                  max={10}
                  step={1}
                  marks
                  valueLabelDisplay="auto"
                  valueLabelFormat={(value) => `${value}/10`}
                  sx={{
                    '& .MuiSlider-markLabel': {
                      fontSize: '0.75rem'
                    }
                  }}
                />
                
                <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1 }}>
                  <Typography variant="body2" color="textSecondary">Not Good</Typography>
                  <Typography variant="body2" color="textSecondary">Great</Typography>
                </Box>
              </Box>
              
              <Box 
                sx={{ 
                  mt: 3, 
                  p: 2, 
                  borderRadius: 2, 
                  bgcolor: darkMode ? 'rgba(143, 184, 156, 0.16)' : 'rgba(92, 138, 107, 0.10)',
                  display: 'flex',
                  alignItems: 'center'
                }}
              >
                <HeartIcon sx={{ mr: 2, color: darkMode ? '#C7BFFF' : '#3E6A4E' }} />
                <Typography>
                  You're feeling <strong>{getMoodLabel(mood)}</strong> today
                </Typography>
              </Box>
            </CardContent>
          </Card>
          
          <Card className="zen-feature-card" elevation={3} sx={{ borderRadius: 3, overflow: 'hidden' }}>
            <CardContent sx={{ p: 3 }}>
              <Typography variant="h6" gutterBottom>
                Journal Tips
              </Typography>
              
              <Typography variant="body2" paragraph>
                - Write freely without worrying about grammar or spelling
              </Typography>
              
              <Typography variant="body2" paragraph>
                - Reflect on both positive and challenging experiences
              </Typography>
              
              <Typography variant="body2" paragraph>
                - Consider what you're grateful for today
              </Typography>
              
              <Typography variant="body2">
                - Use tags to organize your entries and track patterns
              </Typography>
            </CardContent>
          </Card>
        </Grid>
      </Grid>
      
      {/* Add Tag Dialog */}
      <Dialog
        open={tagDialogOpen}
        onClose={() => setTagDialogOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Add Tag</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            label="Tag Name"
            fullWidth
            value={newTag}
            onChange={handleTagInputChange}
            variant="outlined"
            placeholder="e.g., anxiety, gratitude, work"
            InputProps={{
              endAdornment: newTag && (
                <InputAdornment position="end">
                  <IconButton onClick={() => setNewTag('')} edge="end">
                    <CloseIcon />
                  </IconButton>
                </InputAdornment>
              )
            }}
            onKeyPress={(e) => {
              if (e.key === 'Enter') {
                addTag();
              }
            }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTagDialogOpen(false)}>Cancel</Button>
          <Button 
            onClick={addTag} 
            color="primary"
            disabled={!newTag.trim()}
          >
            Add
          </Button>
        </DialogActions>
      </Dialog>
      
      {/* Discard Changes Dialog */}
      <Dialog
        open={discardDialogOpen}
        onClose={() => setDiscardDialogOpen(false)}
      >
        <DialogTitle>Discard Changes?</DialogTitle>
        <DialogContent>
          <Typography>
            You have unsaved changes. Are you sure you want to leave this page? Your changes will be lost.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDiscardDialogOpen(false)}>Cancel</Button>
          <Button 
            onClick={() => navigate('/journal')} 
            color="error"
          >
            Discard
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default JournalForm; 
