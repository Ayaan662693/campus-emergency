/**
 * Vercel Speed Insights initialization
 * Tracks web vitals and performance metrics
 */
import { injectSpeedInsights } from '../node_modules/@vercel/speed-insights/dist/index.mjs';

// Initialize Speed Insights with default configuration
// In production, this will send performance metrics to Vercel
injectSpeedInsights({
  debug: false, // Enable in development if needed
  sampleRate: 1, // Send 100% of events (adjust to 0.5 for 50% sampling if needed)
});
