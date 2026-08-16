const mongoose = require('mongoose');

const connectDB = async () => {
  try {
    // Disable command buffering so queries don't hang for 10s if Mongo is offline
    mongoose.set('bufferCommands', false);

    if (process.env.SKIP_MONGO === 'true') {
      console.log('MongoDB connection skipped for development');
      return;
    }
    
    const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;
    
    if (!mongoUri) {
      throw new Error('MongoDB URI not found in environment variables');
    }
    
    const conn = await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
    
    console.log(`MongoDB Connected: ${conn.connection.host}`);
  } catch (error) {
    console.error(`MongoDB Connection Notice: ${error.message}`);
    if (process.env.NODE_ENV === 'development' || !process.env.NODE_ENV) {
      console.log('Continuing without MongoDB in development mode (using fallback mode)');
    } else {
      process.exit(1);
    }
  }
};

module.exports = connectDB;
 