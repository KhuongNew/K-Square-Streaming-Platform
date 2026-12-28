"""
Reusable librosa audio feature extractor for K-Square Smart Mood System.
Frozen Contract (Doc 01 - Table 1.1 & Doc 03):
- Python libs: librosa==0.10.2.post1, soundfile==0.12.1, numpy==1.26.4, scipy==1.14.1
- Audio window: sr=22050, mono=True, middle 30s (offset = max(0, (duration - 30) / 2), duration=30.0)
"""
from __future__ import annotations

from pathlib import Path
from typing import Dict, List
import warnings

import librosa
import numpy as np
import soundfile as sf

TARGET_SR = 22050
WINDOW_SECONDS = 30.0

FEATURE_NAMES: List[str] = [
    "tempo",
    "onset_strength_mean",
    "onset_strength_std",
    "rms_mean",
    "rms_std",
    "zcr_mean",
    "zcr_std",
    "spectral_centroid_mean",
    "spectral_centroid_std",
    "spectral_bandwidth_mean",
    "spectral_bandwidth_std",
    "spectral_rolloff_mean",
    "spectral_rolloff_std",
    "spectral_flatness_mean",
    "spectral_flatness_std",
    "harmonic_rms_mean",
    "percussive_rms_mean",
    "percussive_harmonic_ratio",
    *[f"spectral_contrast_{i}_mean" for i in range(1, 8)],
    "chroma_stft_mean",
    "chroma_stft_std",
    *[f"mfcc_{i}_mean" for i in range(1, 14)],
    *[f"mfcc_{i}_std" for i in range(1, 14)],
]


def extract_audio_features(audio_path: str | Path) -> Dict[str, float]:
    """Extract deterministic librosa features from the middle 30-second window."""
    path_str = str(audio_path)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            total_duration = float(sf.info(path_str).duration)
        except Exception:  # noqa: BLE001
            total_duration = float(librosa.get_duration(path=path_str))
        offset = max(0.0, (total_duration - WINDOW_SECONDS) / 2.0)
        y, sr = librosa.load(
            path_str,
            sr=TARGET_SR,
            mono=True,
            offset=offset,
            duration=WINDOW_SECONDS,
        )

    if y is None or y.size < TARGET_SR:
        raise ValueError(f"Audio signal too short or empty: {path_str}")

    # Precompute magnitude spectrogram once for spectral features
    stft_mag = np.abs(librosa.stft(y, n_fft=2048, hop_length=512))
    power_spec = stft_mag ** 2

    onset_env = librosa.onset.onset_strength(S=librosa.power_to_db(power_spec, ref=np.max), sr=sr)
    tempo_arr = librosa.feature.tempo(onset_envelope=onset_env, sr=sr)
    tempo = float(np.asarray(tempo_arr).reshape(-1)[0])

    rms = librosa.feature.rms(S=stft_mag)[0]
    zcr = librosa.feature.zero_crossing_rate(y=y, frame_length=2048, hop_length=512)[0]
    centroid = librosa.feature.spectral_centroid(S=stft_mag, sr=sr)[0]
    bandwidth = librosa.feature.spectral_bandwidth(S=stft_mag, sr=sr)[0]
    rolloff = librosa.feature.spectral_rolloff(S=stft_mag, sr=sr)[0]
    flatness = librosa.feature.spectral_flatness(S=stft_mag)[0]

    # Harmonic-percussive separation on spectrogram (fast & informative for Acoustic vs Energetic)
    H_mag, P_mag = librosa.decompose.hpss(stft_mag, margin=1.0)
    h_rms = float(np.mean(librosa.feature.rms(S=H_mag)))
    p_rms = float(np.mean(librosa.feature.rms(S=P_mag)))
    ph_ratio = float(p_rms / (h_rms + 1e-8))

    contrast = librosa.feature.spectral_contrast(S=stft_mag, sr=sr)
    chroma = librosa.feature.chroma_stft(S=power_spec, sr=sr)
    mel_spec = librosa.feature.melspectrogram(S=power_spec, sr=sr, n_mels=128)
    mfcc = librosa.feature.mfcc(S=librosa.power_to_db(mel_spec, ref=np.max), sr=sr, n_mfcc=13)

    feats: Dict[str, float] = {
        "tempo": tempo,
        "onset_strength_mean": float(np.mean(onset_env)),
        "onset_strength_std": float(np.std(onset_env)),
        "rms_mean": float(np.mean(rms)),
        "rms_std": float(np.std(rms)),
        "zcr_mean": float(np.mean(zcr)),
        "zcr_std": float(np.std(zcr)),
        "spectral_centroid_mean": float(np.mean(centroid)),
        "spectral_centroid_std": float(np.std(centroid)),
        "spectral_bandwidth_mean": float(np.mean(bandwidth)),
        "spectral_bandwidth_std": float(np.std(bandwidth)),
        "spectral_rolloff_mean": float(np.mean(rolloff)),
        "spectral_rolloff_std": float(np.std(rolloff)),
        "spectral_flatness_mean": float(np.mean(flatness)),
        "spectral_flatness_std": float(np.std(flatness)),
        "harmonic_rms_mean": h_rms,
        "percussive_rms_mean": p_rms,
        "percussive_harmonic_ratio": ph_ratio,
    }

    for idx in range(7):
        feats[f"spectral_contrast_{idx + 1}_mean"] = float(np.mean(contrast[idx]))

    feats["chroma_stft_mean"] = float(np.mean(chroma))
    feats["chroma_stft_std"] = float(np.std(chroma))

    for idx in range(13):
        feats[f"mfcc_{idx + 1}_mean"] = float(np.mean(mfcc[idx]))
    for idx in range(13):
        feats[f"mfcc_{idx + 1}_std"] = float(np.std(mfcc[idx]))

    for k, v in feats.items():
        if not np.isfinite(v):
            raise ValueError(f"Non-finite feature {k}={v} in {path_str}")

    return feats
