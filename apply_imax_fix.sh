python3 - <<'PY' && cargo build --release --workspace
from pathlib import Path
import re

p = Path("crates/backend/src/dashboard.html")
s = p.read_text()

s = s.replace("const segs = isMobile ? 52 : 88;", "const segs = isMobile ? 64 : 112;", 1)
s = s.replace(
    "const meshFreqSpring = new SpringValue(0.13, 200, 18, 1);",
    "const meshFreqSpring = new SpringValue(0.085, 160, 20, 1);",
    1,
)
s = re.sub(
    r"meshFreqSpring\.target = 0\.09 \+ \(\(sens - 0\.20\) / 2\.80\) \* 0\.14;\s*waveGainSpring\.target = 0\.70 \+ \(\(sens - 0\.20\) / 2\.80\) \* 1\.15;",
    "meshFreqSpring.target = 0.068 + ((sens - 0.20) / 2.80) * 0.048;\n      waveGainSpring.target = 0.72 + ((sens - 0.20) / 2.80) * 0.68;",
    s,
    count=1,
)

new_shader = """// 1. Broad, smooth rolling liquid surface driven by Sound Level
        float gridFlow = sin(pos.x * uMeshFrequency + uWaterPhase) * cos(pos.y * uMeshFrequency + uWaterPhase * 0.82);
        float radialFlow = sin(dist * (uMeshFrequency * 1.15) - uWaterPhase * 1.05) * exp(-dist * 0.012);

        float vocalWeight = clamp(-uStemGeometryBias, 0.0, 1.0);
        float instWeight  = clamp(uStemGeometryBias, 0.0, 1.0);
        float fluidSurface = mix(
          mix(gridFlow, radialFlow, 0.42),
          radialFlow,
          vocalWeight * 0.70
        );
        fluidSurface = mix(fluidSurface, gridFlow, instWeight * 0.70);

        // Gentle low-frequency secondary swell so curves stay rounded
        float gentleSwell = sin(pos.x * 0.065 - uWaterPhase * 0.75 + pos.y * 0.055)
                          * (0.18 + uSoundLevel * 0.38 + uVocal * 0.42);

        // 2. Smooth, rounded "Water on a Woofer" dome & concentric ripples
        float wooferDome = cos(dist * 0.135 - uBeatRipplePhase) * exp(-dist * 0.022);
        float softSubWave = sin(pos.x * 0.085 + uBeatRipplePhase * 0.35) * cos(pos.y * 0.085);
        float beatPeakAmp = (uWooferExcursion * 1.65 + uInstrument * 1.45 + uKickImpulse * 1.35) * uWaveGain;
        float beatStandingWave = (wooferDome * 0.72 + softSubWave * 0.28) * beatPeakAmp;

        float soundWaveAmp = (0.85 + uSoundLevel * 1.35) * uWaveGain;
        float z = (fluidSurface * soundWaveAmp + gentleSwell + beatStandingWave) * (0.50 + uMasterLuminance * 0.55);

        // 3. Smooth C1 raised-cosine shockwave swell on kick drum hits
        if (uShockRadius > 0.01) {
          float ringDiff = abs(dist - uShockRadius);
          float ringWidth = 9.5;
          if (ringDiff < ringWidth) {
            float norm = ringDiff / ringWidth;
            float ringProfile = 0.5 + 0.5 * cos(norm * 3.14159265);
            z += (ringProfile * ringProfile) * uShockIntensity;
          }
        }

        pos.z += z;"""

s = re.sub(
    r"// 1\. Continuous fluid wave motion driven by Sound Level.*?pos\.z \+= z;",
    new_shader,
    s,
    count=1,
    flags=re.DOTALL,
)
s = re.sub(
    r"kickSpring\.impulse\(3\.5\);\s*shockwaveRadius = 1\.0;\s*shockwaveIntensity = 3\.2;",
    "kickSpring.impulse(1.85);\n            shockwaveRadius = 1.0;\n            shockwaveIntensity = 1.65;",
    s,
    count=1,
)

p.write_text(s)
print("[✓] Smoothed mesh pulsation in crates/backend/src/dashboard.html")
PY
