const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, minlength: 8 },

  avatarUrl: { type: String, default: null },
  bio: { type: String, default: '' },
  birthday: { type: String, default: '' },

  provider: { type: String, enum: ['local', 'google'], default: 'local' },

  refreshTokens: [{ type: String }],

  // Assignment 3: student's own switch between Smart and Keyword-only search
  semanticSearchEnabled: { type: Boolean, default: true },

  stats: {
    subjectsCount: { type: Number, default: 0 },
    notesCount: { type: Number, default: 0 },
    quizzesTaken: { type: Number, default: 0 },
    flashcardsReviewed: { type: Number, default: 0 },
    currentStreak: { type: Number, default: 0 }
  }
}, { timestamps: true });

userSchema.pre('save', async function () {
  if (!this.isModified('password') || !this.password) return;
  this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

module.exports = mongoose.model('User', userSchema);
