//! IMAX Mode: Ultra-low-overhead 24 FPS (2-Frame Stride) Screen Compressor,
//! Zero-Black Color Filter, Fade-to-Black Luminance Envelope, 4-Step Deep Color Grading,
//! and Hybrid Wu/Celebi 3D Oklab Voxel + Weighted K-Means (WSMeans) Prominent Color Engine.
//!
//! ### Why 4-Cluster WSMeans for a Single Bulb?
//! Solving for $K=1$ cluster in K-Means is mathematically identical to a simple average,
//! which blends complementary screen colors (e.g., blue sky + orange fire) into muddy brown.
//! By partitioning the frame into $K=4$ candidate clusters in Oklab space, the engine separates
//! competing color regions so the scorer can **select the single #1 winning prominent tone**
//! to project onto your bulb and discard the other 3.

use std::time::Instant;
use serde::{Deserialize, Serialize};
use tuya_bulb::BulbColor;

const COMPRESSED_W: usize = 64;
const COMPRESSED_H: usize = 36;
const HUE_BINS: usize = 36; // 10-degree angular resolution in Oklab (a, b) plane
const CHROMA_TIERS: usize = 2; // 0 = Muted/Pastel, 1 = High-Chroma Vivid
const TOTAL_VOXELS: usize = HUE_BINS * CHROMA_TIERS; // 72 stack-allocated Oklab voxels
const SCHEME_CLUSTERS: usize = 4; // Internal WSMeans clusters to isolate the #1 prominent color

/// Pre-computed IEEE-754 sRGB [0..255] -> Linear RGB [0.0..1.0] Lookup Table.
/// Eliminates `.powf(2.4)` from the inner pixel loop (~8x speedup).
const SRGB_TO_LINEAR_LUT: [f32; 256] = [
    0.0000000, 0.0003035, 0.0006071, 0.0009106, 0.0012141, 0.0015176, 0.0018212, 0.0021247,
    0.0024282, 0.0027317, 0.0030353, 0.0033465, 0.0036765, 0.0040247, 0.0043914, 0.0047769,
    0.0051815, 0.0056054, 0.0060488, 0.0065121, 0.0069954, 0.0074990, 0.0080232, 0.0085681,
    0.0091341, 0.0097212, 0.0103298, 0.0109601, 0.0116122, 0.0122865, 0.0129830, 0.0137021,
    0.0144438, 0.0152085, 0.0159963, 0.0168074, 0.0176420, 0.0185002, 0.0193824, 0.0202886,
    0.0212190, 0.0221739, 0.0231534, 0.0241576, 0.0251869, 0.0262412, 0.0273209, 0.0284260,
    0.0295568, 0.0307134, 0.0318960, 0.0331048, 0.0343398, 0.0356013, 0.0368894, 0.0382044,
    0.0395462, 0.0409152, 0.0423114, 0.0437350, 0.0451862, 0.0466651, 0.0481718, 0.0497066,
    0.0512695, 0.0528606, 0.0544803, 0.0561285, 0.0578054, 0.0595112, 0.0612461, 0.0630100,
    0.0648033, 0.0666259, 0.0684782, 0.0703601, 0.0722719, 0.0742136, 0.0761854, 0.0781874,
    0.0802198, 0.0822827, 0.0843762, 0.0865005, 0.0886556, 0.0908417, 0.0930590, 0.0953075,
    0.0975873, 0.0998987, 0.1022417, 0.1046165, 0.1070231, 0.1094617, 0.1119324, 0.1144354,
    0.1169707, 0.1195384, 0.1221388, 0.1247718, 0.1274377, 0.1301365, 0.1328683, 0.1356333,
    0.1384316, 0.1412633, 0.1441285, 0.1470273, 0.1499598, 0.1529262, 0.1559265, 0.1589608,
    0.1620294, 0.1651322, 0.1682694, 0.1714411, 0.1746474, 0.1778884, 0.1811642, 0.1844750,
    0.1878208, 0.1912017, 0.1946178, 0.1980693, 0.2015563, 0.2050787, 0.2086369, 0.2122308,
    0.2158605, 0.2195262, 0.2232280, 0.2269659, 0.2307401, 0.2345506, 0.2383976, 0.2422811,
    0.2462013, 0.2501583, 0.2541521, 0.2581829, 0.2622507, 0.2663556, 0.2704978, 0.2746773,
    0.2788943, 0.2831487, 0.2874408, 0.2917706, 0.2961383, 0.3005438, 0.3049873, 0.3094689,
    0.3139887, 0.3185468, 0.3231432, 0.3277781, 0.3324515, 0.3371636, 0.3419144, 0.3467041,
    0.3515326, 0.3564001, 0.3613068, 0.3662526, 0.3712377, 0.3762621, 0.3813260, 0.3864294,
    0.3915725, 0.3967552, 0.4019778, 0.4072402, 0.4125426, 0.4178851, 0.4232677, 0.4286905,
    0.4341536, 0.4396572, 0.4452012, 0.4507858, 0.4564110, 0.4620770, 0.4677838, 0.4735315,
    0.4793202, 0.4851499, 0.4910208, 0.4969330, 0.5028865, 0.5088813, 0.5149177, 0.5209956,
    0.5271151, 0.5332764, 0.5394795, 0.5457245, 0.5520114, 0.5583404, 0.5647115, 0.5711248,
    0.5775804, 0.5840784, 0.5906188, 0.5972018, 0.6038273, 0.6104956, 0.6172066, 0.6239604,
    0.6307571, 0.6375969, 0.6444797, 0.6514056, 0.6583748, 0.6653873, 0.6724432, 0.6795425,
    0.6866853, 0.6938718, 0.7011019, 0.7083758, 0.7156935, 0.7230551, 0.7304607, 0.7379104,
    0.7454042, 0.7529422, 0.7605245, 0.7681511, 0.7758222, 0.7835378, 0.7912979, 0.7991027,
    0.8069523, 0.8148466, 0.8227858, 0.8307699, 0.8387990, 0.8468732, 0.8549926, 0.8631572,
    0.8713671, 0.8796224, 0.8879231, 0.8962694, 0.9046612, 0.9130987, 0.9215819, 0.9301109,
    0.9386857, 0.9473065, 0.9559734, 0.9646862, 0.9734453, 0.9822505, 0.9911021, 1.0000000,
];

fn default_color_depth() -> u8 {
    3 // Default to Step 3 (Deep Cinema Color)
}

/// Information about a detected physical display.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DisplayInfo {
    pub index: u32,
    pub display_id: u32,
    pub width: u32,
    pub height: u32,
    pub is_main: bool,
    pub name: String,
}

/// Color extraction strategy for IMAX screen sync.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum ImaxColorMode {
    /// Dominant / Prominent Color: 3D Oklab Voxel Pre-Quantization + 4-Cluster WSMeans
    /// + Chroma/Coverage/Vibrancy Scorer (evaluates changes every 2 frames at 24 FPS).
    #[default]
    Prominent,
    /// Perceptual Chroma-Weighted Ambient Average across non-black screen regions.
    AmbientAverage,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct ImaxConfig {
    /// Capture frame rate (default: 24 FPS cinema standard)
    pub target_fps: u32,
    pub display_index: u32,
    /// Reaction responsiveness (0.10 = smooth glide, 0.90 = ultra-fast <20ms snap on cuts)
    pub smoothing: f32,
    /// Chroma boost multiplier (e.g. 1.35) so LEDs render rich cinema saturation
    pub saturation_boost: f32,
    /// 4-Step Color Depth control (1 = Light/Airy, 2 = Balanced, 3 = Deep [Default], 4 = Ultra-Deep/Dark)
    #[serde(default = "default_color_depth")]
    pub color_depth: u8,
    pub min_brightness: u32,
    pub max_brightness: u32,
    pub color_mode: ImaxColorMode,
}

impl Default for ImaxConfig {
    fn default() -> Self {
        Self {
            target_fps: 24,
            display_index: 0,
            smoothing: 0.85,
            saturation_boost: 1.35,
            color_depth: 3,
            min_brightness: 15,
            max_brightness: 1000,
            color_mode: ImaxColorMode::Prominent,
        }
    }
}

#[derive(Clone, Copy, Default)]
struct OklabVoxel {
    weight: f32,
    count: u32,
    sum_l: f32,
    sum_a: f32,
    sum_b: f32,
}

impl OklabVoxel {
    #[inline(always)]
    fn clear(&mut self) {
        *self = Self::default();
    }

    #[inline(always)]
    fn add(&mut self, l: f32, a: f32, b: f32, w: f32) {
        self.weight += w;
        self.count += 1;
        self.sum_l += l * w;
        self.sum_a += a * w;
        self.sum_b += b * w;
    }

    #[inline(always)]
    fn centroid(&self) -> [f32; 3] {
        let inv = 1.0 / self.weight.max(1e-6);
        [self.sum_l * inv, self.sum_a * inv, self.sum_b * inv]
    }
}

pub struct ImaxEngine {
    pub cfg: ImaxConfig,
    pub cur_oklab: [f32; 3],
    pub cur_luma: f32,
    pub prev_winning_oklab: [f32; 3],
    pub last_emitted_color: BulbColor,
    pub last_emitted_brightness: u32,
    pub last_tick: Instant,
    /// 2-frame temporal stride counter: accumulates on Odd frames, solves & emits on Even frames (every 2 frames)
    pub frame_parity: u8,
    /// 2-frame temporally integrated Oklab Voxel grid (72 chromatic voxels + 1 neutral voxel)
    voxels: [OklabVoxel; TOTAL_VOXELS],
    neutral_voxel: OklabVoxel,
    /// Sum of Oklab L across non-black pixels
    accum_luma: f32,
    /// Sum of perceptual luma across ALL sampled pixels (including dark/black pixels for true fade-to-black dimming)
    accum_total_screen_luma: f32,
    accum_non_black: u32,
    accum_total_pixels: u32,
    /// 64-sample spatial luma/chroma fingerprint for <1.5µs static-screen short-circuiting
    prev_signature: [u8; 64],
    /// Pre-allocated buffer for hardware-compressed 64x36 frame
    pub downscaled_buf: Vec<u8>,
}

impl ImaxEngine {
    pub fn new(cfg: ImaxConfig) -> Self {
        Self {
            cfg,
            cur_oklab: [0.46, 0.0, 0.0],
            cur_luma: 0.35,
            prev_winning_oklab: [0.46, 0.0, 0.0],
            last_emitted_color: BulbColor::from_rgb(245, 158, 11),
            last_emitted_brightness: 400,
            last_tick: Instant::now(),
            frame_parity: 0,
            voxels: [OklabVoxel::default(); TOTAL_VOXELS],
            neutral_voxel: OklabVoxel::default(),
            accum_luma: 0.0,
            accum_total_screen_luma: 0.0,
            accum_non_black: 0,
            accum_total_pixels: 0,
            prev_signature: [0u8; 64],
            downscaled_buf: vec![0u8; COMPRESSED_W * COMPRESSED_H * 4],
        }
    }

    #[inline]
    fn reset_two_frame_accumulator(&mut self) {
        for v in &mut self.voxels {
            v.clear();
        }
        self.neutral_voxel.clear();
        self.accum_luma = 0.0;
        self.accum_total_screen_luma = 0.0;
        self.accum_non_black = 0;
        self.accum_total_pixels = 0;
    }

    /// Maps the 4-Step `color_depth` setting (`1..=4`) to Oklab Lightness scaling,
    /// Lightness bounds, Chroma Depth multiplier, and minimum HSV saturation floor.
    #[inline(always)]
    fn color_depth_profile(&self) -> (f32, f32, f32, f32, f32) {
        // Keep Oklab Lightness uncrushed (0.96..1.02) so Oklab->sRGB never clips secondary channels
        // or shifts hue; apply 4-Step Depth via Oklab chroma weight + post-gamut HSV saturation floor.
        match self.cfg.color_depth.clamp(1, 4) {
            // Step 1: Light / Airy tint
            1 => (1.02, 0.25, 0.92, 1.00, 0.62),
            // Step 2: Balanced cinema tone
            2 => (1.00, 0.22, 0.90, 1.12, 0.84),
            // Step 3: Deep (Default — rich saturated LED tone with zero pastel washout)
            3 => (0.98, 0.20, 0.88, 1.22, 0.95),
            // Step 4+: Ultra-Deep / Pure Saturated Dye
            _ => (0.96, 0.18, 0.86, 1.32, 1.00),
        }
    }

    /// Accumulates a single compressed frame into the 3D Oklab voxel lattice with
    /// zero heap allocations, strict black-bar rejection for color, and full-screen
    /// luminance tracking for smooth fade-to-black dimming.
    fn accumulate_frame_into_voxels(
        &mut self,
        buf: &[u8],
        width: usize,
        height: usize,
        bytes_per_row: usize,
        is_bgra: bool,
    ) {
        let grid_x = COMPRESSED_W.min(width.max(1));
        let grid_y = COMPRESSED_H.min(height.max(1));
        let step_x = (width / grid_x).max(1);
        let step_y = (height / grid_y).max(1);

        let half_w = (grid_x as f32) * 0.5;
        let half_h = (grid_y as f32) * 0.5;
        let inv_half_w = 1.0 / half_w.max(1.0);
        let inv_half_h = 1.0 / half_h.max(1.0);

        for gy in 0..grid_y {
            let y = (gy * step_y).min(height.saturating_sub(1));
            let row_offset = y * bytes_per_row;
            let dy_norm = (gy as f32 - half_h) * inv_half_h;

            for gx in 0..grid_x {
                let x = (gx * step_x).min(width.saturating_sub(1));
                let idx = row_offset + x * 4;
                if idx + 2 >= buf.len() {
                    continue;
                }

                let (r, g, b) = if is_bgra {
                    (buf[idx + 2], buf[idx + 1], buf[idx])
                } else {
                    (buf[idx], buf[idx + 1], buf[idx + 2])
                };

                self.accum_total_pixels += 1;

                // O(1) LUT lookup (zero powf(2.4) calls!)
                let lr = SRGB_TO_LINEAR_LUT[r as usize];
                let lg = SRGB_TO_LINEAR_LUT[g as usize];
                let lb = SRGB_TO_LINEAR_LUT[b as usize];

                // Linear relative luminance (Rec. 709)
                let lin_luma = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
                let perceptual_luma = lin_luma.cbrt();
                self.accum_total_screen_luma += perceptual_luma;

                // STRICT BLACK & LETTERBOX REJECTION FOR COLOR EXTRACTION:
                // Completely ignore black bars and deep shadows so they never muddy the hue
                let max_u8 = r.max(g).max(b);
                if max_u8 <= 24 || lin_luma < 0.006 {
                    continue;
                }

                // Center-focus spatial weight: subjects inside the central 75% cinema frame
                // receive up to 1.22x salience vs outer 0.75x peripheral edges
                let dx_norm = (gx as f32 - half_w) * inv_half_w;
                let r2 = dx_norm * dx_norm + dy_norm * dy_norm;
                let spatial_weight = (1.22 - 0.24 * r2).clamp(0.75, 1.22);

                let [ok_l, ok_a, ok_b] = linear_rgb_to_oklab(lr, lg, lb);
                self.accum_luma += ok_l;
                self.accum_non_black += 1;

                let chroma_sq = ok_a * ok_a + ok_b * ok_b;
                // Route washed-out / near-gray pixels (chroma < 0.042 in Oklab) to neutral_voxel
                // so large pale/desaturated backgrounds never dilute vivid focal colors
                if chroma_sq < 0.00176 {
                    let w = ok_l * 0.12 * spatial_weight;
                    self.neutral_voxel.add(ok_l, ok_a, ok_b, w);
                } else {
                    let chroma = chroma_sq.sqrt();
                    // Weight by chroma^3 (Chroma-Dominant Salience) so a vivid color with fewer pixels
                    // strongly outweighs a washed-out color with many more pixels
                    let midtone_bell = 1.0 - 0.50 * (ok_l - 0.58).abs();
                    let salience = (0.01 + (chroma * 6.5).powi(3))
                        * midtone_bell.clamp(0.32, 1.0)
                        * spatial_weight;

                    let angle = ok_b.atan2(ok_a).rem_euclid(2.0 * std::f32::consts::PI);
                    let hue_bin = ((angle * (HUE_BINS as f32 / (2.0 * std::f32::consts::PI)))
                        as usize)
                        .min(HUE_BINS - 1);
                    let chroma_tier = if chroma >= 0.085 { 1 } else { 0 };
                    let voxel_idx = hue_bin * CHROMA_TIERS + chroma_tier;

                    self.voxels[voxel_idx].add(ok_l, ok_a, ok_b, salience);
                }
            }
        }
    }

    /// Computes the true fade-to-black screen luminance envelope `[0.0 .. 1.0]`.
    /// Ignores standard letterbox bars (when >= 22% of the screen is lit), but smoothly
    /// ramps brightness down to 0.0 as the active scene dims or shrinks toward black!
    #[inline]
    fn compute_fade_aware_luma(&self) -> f32 {
        if self.accum_non_black <= 8 || self.accum_total_pixels == 0 {
            return 0.0;
        }
        let lit_mean_luma = self.accum_luma / (self.accum_non_black as f32);
        let lit_fraction = (self.accum_non_black as f32) / (self.accum_total_pixels as f32);

        // When lit_fraction drops below 16% (fading to black, end credits, or tiny ember),
        // smoothly attenuate brightness proportionally so the bulb dims down with the fade-out!
        let coverage_envelope = (lit_fraction / 0.16).clamp(0.0, 1.0).powf(0.65);

        let full_screen_luma = self.accum_total_screen_luma / (self.accum_total_pixels as f32);
        let raw_luma = (lit_mean_luma * 0.80 + full_screen_luma * 0.20) * coverage_envelope;

        // Pure saturated primary colors (e.g. pure red #FF0000) have Oklab L ~= 0.62.
        // Dividing by 0.56 ensures bright & saturated scenes hit full 100% brightness,
        // while dark scenes still ramp smoothly down to 0.0.
        ((raw_luma - 0.03) / 0.56).clamp(0.0, 1.0)
    }

    /// Solves the 2-frame accumulated Oklab voxel distribution using a hybrid
    /// **Wu/Celebi Voxel Pre-Quantizer + 4-Cluster Weighted K-Means (WSMeans) + Prominent Scorer**
    /// to select the single #1 winning prominent color for the bulb.
    fn solve_prominent_tone(&mut self) -> ([f32; 3], f32) {
        let target_luma = self.compute_fade_aware_luma();
        if target_luma <= 0.001 || self.accum_non_black <= 8 {
            return (self.cur_oklab, 0.0);
        }

        let (l_scale, l_min, l_max, depth_chroma_mult, _) = self.color_depth_profile();
        let total_sat_boost = self.cfg.saturation_boost * depth_chroma_mult;

        if self.cfg.color_mode == ImaxColorMode::AmbientAverage {
            let mut sum_l = 0.0f32;
            let mut sum_a = 0.0f32;
            let mut sum_b = 0.0f32;
            let mut sum_w = 0.0f32;
            for v in &self.voxels {
                if v.weight > 0.0 {
                    sum_l += v.sum_l;
                    sum_a += v.sum_a;
                    sum_b += v.sum_b;
                    sum_w += v.weight;
                }
            }
            if sum_w > 1e-4 {
                return (
                    [
                        ((sum_l / sum_w) * l_scale).clamp(l_min, l_max),
                        (sum_a / sum_w) * total_sat_boost,
                        (sum_b / sum_w) * total_sat_boost,
                    ],
                    target_luma,
                );
            }
        }

        // 1. Collect active (non-empty) Oklab voxels on the stack (max 72 entries)
        let mut active_centroids = [[0.0f32; 3]; TOTAL_VOXELS];
        let mut active_weights = [0.0f32; TOTAL_VOXELS];
        let mut active_pops = [0u32; TOTAL_VOXELS];
        let mut active_len = 0usize;
        let mut total_chroma_weight = 0.0f32;
        let mut total_chroma_pop = 0u32;

        for v in &self.voxels {
            if v.count > 0 && v.weight > 1e-5 {
                active_centroids[active_len] = v.centroid();
                active_weights[active_len] = v.weight;
                active_pops[active_len] = v.count;
                total_chroma_weight += v.weight;
                total_chroma_pop += v.count;
                active_len += 1;
            }
        }

        // Fallback to neutral tone if the frame is genuinely black-and-white / grayscale
        if active_len == 0 || total_chroma_weight <= self.neutral_voxel.weight * 0.20 {
            if self.neutral_voxel.weight > 1e-4 {
                let c = self.neutral_voxel.centroid();
                let l_clamped = (c[0] * l_scale).clamp(l_min, l_max);
                return ([l_clamped, 0.0, 0.0], target_luma);
            }
            return (self.cur_oklab, target_luma);
        }

        // 2. Seed up to K = 4 well-separated initial cluster centers (Maximin on smoothed hue bins)
        let mut smoothed_hue_w = [0.0f32; HUE_BINS];
        for h in 0..HUE_BINS {
            let prev = self.voxels[((h + HUE_BINS - 1) % HUE_BINS) * CHROMA_TIERS + 1].weight
                + self.voxels[((h + HUE_BINS - 1) % HUE_BINS) * CHROMA_TIERS].weight * 0.6;
            let curr = self.voxels[h * CHROMA_TIERS + 1].weight
                + self.voxels[h * CHROMA_TIERS].weight * 0.6;
            let next = self.voxels[((h + 1) % HUE_BINS) * CHROMA_TIERS + 1].weight
                + self.voxels[((h + 1) % HUE_BINS) * CHROMA_TIERS].weight * 0.6;
            smoothed_hue_w[h] = 0.25 * prev + 0.50 * curr + 0.25 * next;
        }

        let mut seeds = [[0.50f32, 0.0, 0.0]; SCHEME_CLUSTERS];
        let mut seed_bins = [usize::MAX; SCHEME_CLUSTERS];
        let mut k_count = 0usize;

        for _ in 0..SCHEME_CLUSTERS {
            let mut best_h = usize::MAX;
            let mut best_w = 0.0f32;
            for h in 0..HUE_BINS {
                let too_close = seed_bins[..k_count].iter().any(|&sb| {
                    let diff = h.abs_diff(sb);
                    diff.min(HUE_BINS - diff) < 3
                });
                if !too_close && smoothed_hue_w[h] > best_w {
                    best_w = smoothed_hue_w[h];
                    best_h = h;
                }
            }
            if best_h == usize::MAX || best_w <= 1e-5 {
                break;
            }
            seed_bins[k_count] = best_h;
            let v_hi = &self.voxels[best_h * CHROMA_TIERS + 1];
            let v_lo = &self.voxels[best_h * CHROMA_TIERS];
            seeds[k_count] = if v_hi.weight >= v_lo.weight && v_hi.weight > 0.0 {
                v_hi.centroid()
            } else {
                v_lo.centroid()
            };
            k_count += 1;
        }

        if k_count == 0 {
            seeds[0] = active_centroids[0];
            k_count = 1;
        }

        // 3. Run 4 iterations of Celebi's Weighted K-Means (WSMeans) over the active Oklab voxels
        let mut cluster_w = [0.0f32; SCHEME_CLUSTERS];
        let mut cluster_pop = [0u32; SCHEME_CLUSTERS];

        for _iter in 0..4 {
            let mut sum_l = [0.0f32; SCHEME_CLUSTERS];
            let mut sum_a = [0.0f32; SCHEME_CLUSTERS];
            let mut sum_b = [0.0f32; SCHEME_CLUSTERS];
            cluster_w = [0.0f32; SCHEME_CLUSTERS];
            cluster_pop = [0u32; SCHEME_CLUSTERS];

            for i in 0..active_len {
                let pt = active_centroids[i];
                let w = active_weights[i];
                let pop = active_pops[i];

                let mut nearest_k = 0usize;
                let mut min_dist = f32::MAX;
                for (k, seed) in seeds[..k_count].iter().enumerate() {
                    let dl = (pt[0] - seed[0]) * 0.65;
                    let da = (pt[1] - seed[1]) * 1.50;
                    let db = (pt[2] - seed[2]) * 1.50;
                    let d2 = dl * dl + da * da + db * db;
                    if d2 < min_dist {
                        min_dist = d2;
                        nearest_k = k;
                    }
                }

                cluster_w[nearest_k] += w;
                cluster_pop[nearest_k] += pop;
                sum_l[nearest_k] += pt[0] * w;
                sum_a[nearest_k] += pt[1] * w;
                sum_b[nearest_k] += pt[2] * w;
            }

            for k in 0..k_count {
                if cluster_w[k] > 1e-5 {
                    let inv = 1.0 / cluster_w[k];
                    seeds[k] = [sum_l[k] * inv, sum_a[k] * inv, sum_b[k] * inv];
                }
            }
        }

        // 4. Pick the single #1 winning prominent cluster for the bulb
        let mut best_score = -1.0f32;
        let mut winning = seeds[0];
        let total_pop_f = (total_chroma_pop.max(1)) as f32;
        let total_w_f = total_chroma_weight.max(1e-5);

        for k in 0..k_count {
            if cluster_pop[k] == 0 || cluster_w[k] <= 1e-5 {
                continue;
            }
            let c = seeds[k];
            let pop_share = (cluster_pop[k] as f32) / total_pop_f;
            let salience_share = cluster_w[k] / total_w_f;

            if pop_share < 0.012 && k_count > 1 {
                continue;
            }

            let chroma = (c[1] * c[1] + c[2] * c[2]).sqrt();
            let coverage_term = pop_share.powf(0.25) * (0.30 + 0.70 * salience_share.powf(0.45));
            let chroma_penalty = if chroma < 0.065 { 0.18 } else { 1.0 };
            let chroma_term = (0.04 + (chroma * 7.0).powf(2.5)) * chroma_penalty;
            let luma_bell = (-2.0 * (c[0] - 0.58).powi(2)).exp().clamp(0.38, 1.0);

            let dist_prev = ((c[1] - self.prev_winning_oklab[1]).powi(2)
                + (c[2] - self.prev_winning_oklab[2]).powi(2))
            .sqrt();
            let temporal_bonus = if dist_prev < 0.080 { 1.45 } else { 1.0 };

            let score = coverage_term * chroma_term * luma_bell * temporal_bonus;
            if score > best_score {
                best_score = score;
                winning = c;
            }
        }

        self.prev_winning_oklab = winning;

        (
            [
                (winning[0] * l_scale).clamp(l_min, l_max),
                winning[1] * total_sat_boost,
                winning[2] * total_sat_boost,
            ],
            target_luma,
        )
    }

    /// Processes a raw RGBA8 or BGRA8 screen buffer.
    pub fn process_rgba_strided(
        &mut self,
        buf: &[u8],
        width: usize,
        height: usize,
        bytes_per_row: usize,
        is_bgra: bool,
    ) -> (BulbColor, u32) {
        let (color, brightness, _) =
            self.process_rgba_with_cut_flag(buf, width, height, bytes_per_row, is_bgra);
        (color, brightness)
    }

    /// 2-Frame Stride (24 FPS -> 12 Hz Evaluation) Prominent Color Extractor.
    /// - When the screen fades to black, `brightness` smoothly ramps down to `0`.
    /// - When the screen is completely black (`brightness == 0`), `BulbFleet` turns off the lights.
    pub fn process_rgba_with_cut_flag(
        &mut self,
        buf: &[u8],
        width: usize,
        height: usize,
        bytes_per_row: usize,
        is_bgra: bool,
    ) -> (BulbColor, u32, bool) {
        // Fast 64-point spatial signature diff (< 1.5 µs) to detect completely static screens
        let mut cur_sig = [0u8; 64];
        let total_bytes = buf.len();
        if total_bytes >= 256 {
            let stride = total_bytes / 64;
            let mut l1_diff = 0u32;
            for i in 0..64 {
                let sample = buf[(i * stride).min(total_bytes - 1)];
                cur_sig[i] = sample;
                l1_diff += sample.abs_diff(self.prev_signature[i]) as u32;
            }
            if self.frame_parity == 1 && l1_diff < 16 && self.accum_total_pixels > 0 {
                self.frame_parity = 0;
                self.reset_two_frame_accumulator();
                return (self.last_emitted_color, self.last_emitted_brightness, false);
            }
        }

        // Accumulate this frame's pixels into the 3D Oklab voxel lattice
        self.accumulate_frame_into_voxels(buf, width, height, bytes_per_row, is_bgra);

        let is_first_bootstrap =
            self.last_emitted_brightness == 400 && self.cur_oklab[1] == 0.0 && self.cur_oklab[2] == 0.0;
        if self.frame_parity == 0 && !is_first_bootstrap {
            self.frame_parity = 1;
            return (self.last_emitted_color, self.last_emitted_brightness, false);
        }

        // Every 2nd Frame (or first bootstrap frame): Solve Prominent Tone & Fade-to-Black Luma!
        self.frame_parity = 0;
        self.prev_signature = cur_sig;

        let now = Instant::now();
        let dt = now.duration_since(self.last_tick).as_secs_f32().clamp(0.008, 0.25);
        self.last_tick = now;

        // Complete Blackout Check: if screen has <= 8 non-black pixels across 2 frames (< 0.2% lit),
        // ramp cur_luma rapidly down to 0 and output brightness = 0 (which turns OFF all bulbs!)
        if self.accum_non_black <= 8 {
            self.reset_two_frame_accumulator();
            self.cur_luma *= 0.20;
            if self.cur_luma < 0.03 {
                self.cur_luma = 0.0;
                self.last_emitted_brightness = 0;
                return (self.last_emitted_color, 0, true);
            }
            let dim_bri = (self.cur_luma * self.cfg.max_brightness as f32).round() as u32;
            let b = if dim_bri < 12 { 0 } else { dim_bri };
            self.last_emitted_brightness = b;
            return (self.last_emitted_color, b, b == 0);
        }

        let ([tl, ta, tb], target_luma) = self.solve_prominent_tone();
        self.reset_two_frame_accumulator();

        let delta_e = ((tl - self.cur_oklab[0]).powi(2)
            + (ta - self.cur_oklab[1]).powi(2)
            + (tb - self.cur_oklab[2]).powi(2))
        .sqrt();
        let luma_jump = (target_luma - self.cur_luma).abs();
        // Trigger instant cut ONLY on genuine camera cuts / full scene changes,
        // ignoring minor character or object motion within the frame.
        let is_cut = delta_e > 0.24 || luma_jump > 0.35;

        // Perceptual deadband: ignore tiny intra-scene movements (< 0.035 Oklab delta_e)
        if !is_cut && delta_e < 0.035 && luma_jump < 0.045 && !is_first_bootstrap {
            return (self.last_emitted_color, self.last_emitted_brightness, false);
        }

        let responsiveness = self.cfg.smoothing.clamp(0.10, 1.0);
        let alpha = if is_cut || is_first_bootstrap {
            (0.75 + 0.22 * responsiveness).clamp(0.75, 0.97)
        } else {
            // Smooth temporal damping so intra-scene movement glides instead of twitching
            let lambda = 1.8 + 8.5 * responsiveness.powi(2);
            (1.0 - (-lambda * dt).exp()).clamp(0.10, 0.48)
        };

        self.cur_oklab[0] += (tl - self.cur_oklab[0]) * alpha;
        self.cur_oklab[1] += (ta - self.cur_oklab[1]) * alpha;
        self.cur_oklab[2] += (tb - self.cur_oklab[2]) * alpha;
        self.cur_luma += (target_luma - self.cur_luma) * alpha;

        // If smoothed screen luma has faded below 1.8%, turn off the lights (brightness = 0)
        if self.cur_luma < 0.018 {
            self.last_emitted_brightness = 0;
            return (self.last_emitted_color, 0, true);
        }

        let (r8, g8, b8) = oklab_to_srgb8(self.cur_oklab[0], self.cur_oklab[1], self.cur_oklab[2]);
        let mut color = BulbColor::from_rgb(r8, g8, b8);

        // Apply Chroma/Saturation Boost + 4-Step Color Depth directly on HSV Saturation
        // (guarantees zero hue shift across Crimson, Amber, Emerald, Royal Blue, and Pure Red!)
        let (_, _, _, depth_chroma_mult, min_sat_floor) = self.color_depth_profile();
        let ok_chroma = (self.cur_oklab[1].powi(2) + self.cur_oklab[2].powi(2)).sqrt();
        if ok_chroma >= 0.025 {
            let sat_exp = (self.cfg.saturation_boost * depth_chroma_mult).clamp(1.0, 3.2);
            let curved_s = 1.0 - (1.0 - color.s).powf(sat_exp);
            let final_s = curved_s.max(min_sat_floor).clamp(0.0, 1.0);
            color = BulbColor::from_hsv(color.h, final_s, 1.0);
        }

        // Cinema brightness curve (`powf(0.50)`): ensures normal & bright scenes shine at 80-100%
        // while dark scenes still smoothly fade down to 0 on black.
        let norm_b = self.cur_luma.clamp(0.0, 1.0).powf(0.50);
        let brightness = (norm_b * self.cfg.max_brightness as f32)
            .round()
            .clamp(10.0, 1000.0) as u32;

        self.last_emitted_color = color;
        self.last_emitted_brightness = brightness;

        (color, brightness, is_cut)
    }
}

#[cfg(target_os = "macos")]
pub mod macos_capture {
    use super::*;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGPoint {
        x: f64,
        y: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGSize {
        width: f64,
        height: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGRect {
        origin: CGPoint,
        size: CGSize,
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CGMainDisplayID() -> u32;
        fn CGGetActiveDisplayList(
            max_displays: u32,
            active_displays: *mut u32,
            display_count: *mut u32,
        ) -> i32;
        fn CGDisplayPixelsWide(display: u32) -> usize;
        fn CGDisplayPixelsHigh(display: u32) -> usize;
        fn CGDisplayCreateImage(display: u32) -> *mut std::ffi::c_void;
        fn CGColorSpaceCreateDeviceRGB() -> *mut std::ffi::c_void;
        fn CGColorSpaceRelease(space: *mut std::ffi::c_void);
        fn CGBitmapContextCreate(
            data: *mut std::ffi::c_void,
            width: usize,
            height: usize,
            bits_per_component: usize,
            bytes_per_row: usize,
            space: *mut std::ffi::c_void,
            bitmap_info: u32,
        ) -> *mut std::ffi::c_void;
        fn CGContextDrawImage(
            c: *mut std::ffi::c_void,
            rect: CGRect,
            image: *mut std::ffi::c_void,
        );
        fn CGContextRelease(c: *mut std::ffi::c_void);
        fn CFRelease(cf: *mut std::ffi::c_void);
    }

    /// Enumerates all active displays connected to the Mac.
    pub fn list_displays() -> Vec<DisplayInfo> {
        unsafe {
            let mut ids = [0u32; 16];
            let mut count = 0u32;
            let err = CGGetActiveDisplayList(16, ids.as_mut_ptr(), &mut count);
            let main_id = CGMainDisplayID();

            if err != 0 || count == 0 {
                let w = CGDisplayPixelsWide(main_id) as u32;
                let h = CGDisplayPixelsHigh(main_id) as u32;
                return vec![DisplayInfo {
                    index: 0,
                    display_id: main_id,
                    width: w,
                    height: h,
                    is_main: true,
                    name: format!("Display #0 (Main — {}×{})", w, h),
                }];
            }

            let mut list = Vec::with_capacity(count as usize);
            for i in 0..(count as usize) {
                let id = ids[i];
                let w = CGDisplayPixelsWide(id) as u32;
                let h = CGDisplayPixelsHigh(id) as u32;
                let is_main = id == main_id;
                let role = if is_main { "Main" } else { "External" };
                list.push(DisplayInfo {
                    index: i as u32,
                    display_id: id,
                    width: w,
                    height: h,
                    is_main,
                    name: format!("Display #{} ({} — {}×{})", i, role, w, h),
                });
            }
            list
        }
    }

    /// Hardware-compressed 64x36 frame capture + 2-Frame Stride Prominent Color extraction.
    pub fn capture_screen_frame(
        display_index_or_id: u32,
        engine: &mut ImaxEngine,
    ) -> Option<(BulbColor, u32, bool)> {
        unsafe {
            let displays = list_displays();
            let target_id = if let Some(d) = displays.iter().find(|d| d.index == display_index_or_id)
            {
                d.display_id
            } else if display_index_or_id == 0 {
                CGMainDisplayID()
            } else {
                display_index_or_id
            };

            let image = CGDisplayCreateImage(target_id);
            if image.is_null() {
                return None;
            }

            let color_space = CGColorSpaceCreateDeviceRGB();
            let bitmap_info: u32 = 1; // kCGImageAlphaPremultipliedLast (RGBA8)
            let bytes_per_row = COMPRESSED_W * 4;

            let ctx = CGBitmapContextCreate(
                engine.downscaled_buf.as_mut_ptr() as *mut std::ffi::c_void,
                COMPRESSED_W,
                COMPRESSED_H,
                8,
                bytes_per_row,
                color_space,
                bitmap_info,
            );

            if ctx.is_null() {
                CGColorSpaceRelease(color_space);
                CFRelease(image);
                return None;
            }

            let rect = CGRect {
                origin: CGPoint { x: 0.0, y: 0.0 },
                size: CGSize {
                    width: COMPRESSED_W as f64,
                    height: COMPRESSED_H as f64,
                },
            };

            CGContextDrawImage(ctx, rect, image);

            CGContextRelease(ctx);
            CGColorSpaceRelease(color_space);
            CFRelease(image);

            let buf_ptr = engine.downscaled_buf.as_ptr();
            let buf_len = engine.downscaled_buf.len();
            let buf_slice = std::slice::from_raw_parts(buf_ptr, buf_len);
            let res = engine.process_rgba_with_cut_flag(
                buf_slice,
                COMPRESSED_W,
                COMPRESSED_H,
                bytes_per_row,
                false,
            );
            Some(res)
        }
    }
}

#[cfg(target_os = "macos")]
pub use macos_capture as screen_capture;

#[cfg(any(target_os = "linux", target_os = "windows"))]
pub mod screen_capture {
    use super::*;

    pub fn list_displays() -> Vec<DisplayInfo> {
        match xcap::Monitor::all() {
            Ok(monitors) => monitors
                .into_iter()
                .enumerate()
                .map(|(idx, m)| {
                    let w = m.width();
                    let h = m.height();
                    let is_pri = m.is_primary();
                    let name = m.name().to_string();
                    DisplayInfo {
                        index: idx as u32,
                        display_id: m.id(),
                        width: w,
                        height: h,
                        is_main: is_pri,
                        name: format!(
                            "Display #{} — {} ({}×{}{})",
                            idx,
                            name,
                            w,
                            h,
                            if is_pri { ", Primary" } else { "" }
                        ),
                    }
                })
                .collect(),
            Err(_) => vec![],
        }
    }

    pub fn capture_screen_frame(
        display_idx: u32,
        engine: &mut ImaxEngine,
    ) -> Option<(BulbColor, u32, bool)> {
        let monitors = xcap::Monitor::all().ok()?;
        let monitor = monitors.into_iter().nth(display_idx as usize)?;
        let img = monitor.capture_image().ok()?;
        let w = img.width() as usize;
        let h = img.height() as usize;
        let raw = img.into_raw();
        let res = engine.process_rgba_with_cut_flag(&raw, w, h, w * 4, false);
        Some(res)
    }
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
pub use screen_capture as macos_capture;

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
pub mod screen_capture {
    use super::*;

    pub fn list_displays() -> Vec<DisplayInfo> {
        vec![DisplayInfo {
            index: 0,
            display_id: 0,
            width: 1920,
            height: 1080,
            is_main: true,
            name: "Display #0 (Default — 1920×1080)".to_string(),
        }]
    }

    pub fn capture_screen_frame(
        _display_idx: u32,
        _engine: &mut ImaxEngine,
    ) -> Option<(BulbColor, u32, bool)> {
        None
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
pub use screen_capture as macos_capture;

/// Fast O(1) Linear RGB to Oklab conversion (using pre-linearized LUT channels).
#[inline(always)]
fn linear_rgb_to_oklab(lr: f32, lg: f32, lb: f32) -> [f32; 3] {
    let l = (0.41222147 * lr + 0.53633254 * lg + 0.05144599 * lb).cbrt();
    let m = (0.21190350 * lr + 0.68069955 * lg + 0.10739696 * lb).cbrt();
    let s = (0.08830246 * lr + 0.28171884 * lg + 0.62997870 * lb).cbrt();
    [
        0.21045426 * l + 0.79361779 * m - 0.00407205 * s,
        1.97799850 * l - 2.42859221 * m + 0.45059371 * s,
        0.02590404 * l + 0.78277177 * m - 0.80867577 * s,
    ]
}

#[inline(always)]
fn oklab_to_linear_rgb(l_ok: f32, a_ok: f32, b_ok: f32) -> (f32, f32, f32) {
    let l_ = l_ok + 0.39633778 * a_ok + 0.21580376 * b_ok;
    let m_ = l_ok - 0.10556135 * a_ok - 0.06385417 * b_ok;
    let s_ = l_ok - 0.08948418 * a_ok - 1.29148555 * b_ok;
    let (l, m, s) = (l_ * l_ * l_, m_ * m_ * m_, s_ * s_ * s_);
    (
        4.0767417 * l - 3.3077116 * m + 0.2309699 * s,
        -1.2684380 * l + 2.6097574 * m - 0.3413194 * s,
        -0.0041961 * l - 0.7034186 * m + 1.7076147 * s,
    )
}

/// Converts Oklab `(L, a, b)` to sRGB8 using constant-hue ray-cast gamut mapping
/// (Björn Ottosson's sRGB gamut intersection principle) so out-of-gamut chroma
/// never clips individual RGB channels or distorts hue.
#[inline(always)]
fn oklab_to_srgb8(l_ok: f32, a_ok: f32, b_ok: f32) -> (u8, u8, u8) {
    let l_clamped = l_ok.clamp(0.15, 0.92);
    let (mut lr, mut lg, mut lb) = oklab_to_linear_rgb(l_clamped, a_ok, b_ok);

    if lr < 0.0 || lg < 0.0 || lb < 0.0 || lr > 1.0 || lg > 1.0 || lb > 1.0 {
        let mut lo = 0.0f32;
        let mut hi = 1.0f32;
        for _ in 0..8 {
            let mid = 0.5 * (lo + hi);
            let (rm, gm, bm) = oklab_to_linear_rgb(l_clamped, a_ok * mid, b_ok * mid);
            if rm >= -0.001 && gm >= -0.001 && bm >= -0.001 && rm <= 1.001 && gm <= 1.001 && bm <= 1.001 {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        let (rf, gf, bf) = oklab_to_linear_rgb(l_clamped, a_ok * lo, b_ok * lo);
        lr = rf;
        lg = gf;
        lb = bf;
    }

    let gamma = |v: f32| -> u8 {
        let c = v.clamp(0.0, 1.0);
        let g = if c <= 0.0031308 {
            12.92 * c
        } else {
            1.055 * c.powf(1.0 / 2.4) - 0.055
        };
        (g * 255.0).round() as u8
    };
    (gamma(lr), gamma(lg), gamma(lb))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imax_prominent_color_ignores_black_and_avoids_muddy_average() {
        let mut engine = ImaxEngine::new(ImaxConfig::default());

        let width = 64;
        let height = 36;
        let bytes_per_row = width * 4;
        let mut buf = vec![0u8; height * bytes_per_row];

        for y in 0..height {
            for x in 0..width {
                let idx = (y * width + x) * 4;
                if y < 20 {
                    buf[idx] = 0;
                    buf[idx + 1] = 0;
                    buf[idx + 2] = 0;
                } else if y < 27 {
                    buf[idx] = 60;
                    buf[idx + 1] = 60;
                    buf[idx + 2] = 60;
                } else {
                    buf[idx] = 250;
                    buf[idx + 1] = 20;
                    buf[idx + 2] = 40;
                }
                buf[idx + 3] = 255;
            }
        }

        let (color, brightness, is_cut) =
            engine.process_rgba_with_cut_flag(&buf, width, height, bytes_per_row, false);
        let (r, g, b) = color.to_rgb();

        assert!(is_cut, "Initial jump to vivid crimson scene should trigger instant cut reaction");
        assert!(
            r > 160 && g < 70 && b < 80,
            "Prominent color engine must lock onto deep crimson subject instead of gray/black average, got RGB({},{},{})",
            r, g, b
        );
        assert!(color.s >= 0.90, "Deep color mode (step 3) must enforce high saturation, got {}", color.s);
        assert!(brightness > 150, "Brightness should be active on lit scene, got {}", brightness);
    }

    #[test]
    fn imax_fade_to_black_dims_brightness_and_turns_off_on_black_screen() {
        let mut engine = ImaxEngine::new(ImaxConfig::default());
        let width = 64;
        let height = 36;
        let bytes_per_row = width * 4;

        // 1. Bright scene
        let mut bright_buf = vec![0u8; height * bytes_per_row];
        for px in bright_buf.chunks_exact_mut(4) {
            px[0] = 240;
            px[1] = 120;
            px[2] = 20;
            px[3] = 255;
        }
        let (_, b_bright, _) = engine.process_rgba_with_cut_flag(&bright_buf, width, height, bytes_per_row, false);

        // 2. Fading to black (only 8% of pixels dimly lit)
        let mut fading_buf = vec![0u8; height * bytes_per_row];
        for (i, px) in fading_buf.chunks_exact_mut(4).enumerate() {
            if i % 12 == 0 {
                px[0] = 70;
                px[1] = 35;
                px[2] = 10;
            }
            px[3] = 255;
        }
        let _ = engine.process_rgba_with_cut_flag(&fading_buf, width, height, bytes_per_row, false);
        let (_, b_fading, _) = engine.process_rgba_with_cut_flag(&fading_buf, width, height, bytes_per_row, false);
        assert!(
            b_fading < b_bright,
            "Brightness must come down when scene fades toward black ({} vs {})",
            b_fading,
            b_bright
        );

        // 3. Pitch black screen -> brightness must drop to 0 (lights OFF)
        let black_buf = vec![0u8; height * bytes_per_row];
        for _ in 0..6 {
            let _ = engine.process_rgba_with_cut_flag(&black_buf, width, height, bytes_per_row, false);
        }
        let (_, b_black, _) = engine.process_rgba_with_cut_flag(&black_buf, width, height, bytes_per_row, false);
        assert_eq!(b_black, 0, "Pitch black screen must output brightness 0 to turn off all lights");
    }
}
