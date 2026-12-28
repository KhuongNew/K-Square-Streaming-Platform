import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.feature_selection import mutual_info_classif
from sklearn.metrics import accuracy_score, classification_report, f1_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict, cross_val_score, train_test_split
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import MinMaxScaler
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier

deam = pd.read_csv(r"E:\IT_PTIT\NAM_3\HKII\LTWeb\ksquare_ml_experiments\deam_extracted_cache.csv")
mer = pd.read_csv(r"E:\IT_PTIT\NAM_3\HKII\LTWeb\ksquare_ml_experiments\mer4q_extracted_cache.csv")
feat_cols = [c for c in mer.columns if c not in ["track_id", "quadrant", "pquad", "mood_label"]]

vm, am = deam["valence_mean"].median(), deam["arousal_mean"].median()
deam["mood_label"] = np.where(
    deam["arousal_mean"] >= am,
    np.where(deam["valence_mean"] >= vm, "ENERGETIC", "FOCUS_ACOUSTIC"),
    np.where(deam["valence_mean"] >= vm, "HAPPY_CHILL", "SAD_BALLAD"),
)
deam["source"] = "DEAM"
deam["track_uid"] = "DEAM_" + deam["track_id"].astype(str)
mer["source"] = "MER4Q"
mer["track_uid"] = "MER4Q_" + mer["track_id"].astype(str)

pool = pd.concat(
    [deam[["track_uid", "source", "mood_label"] + feat_cols], mer[["track_uid", "source", "mood_label"] + feat_cols]],
    ignore_index=True,
)
X_clip = pool[feat_cols].apply(lambda s: s.clip(s.quantile(0.01), s.quantile(0.99)))

skf = StratifiedKFold(n_splits=10, shuffle=True, random_state=42)
p1 = cross_val_predict(
    Pipeline([("sc", MinMaxScaler()), ("c", SVC(C=3.0, probability=True, class_weight="balanced", random_state=42))]),
    X_clip,
    pool["mood_label"],
    cv=skf,
    method="predict_proba",
)
p2 = cross_val_predict(
    Pipeline([("sc", MinMaxScaler()), ("c", RandomForestClassifier(n_estimators=300, class_weight="balanced", random_state=42))]),
    X_clip,
    pool["mood_label"],
    cv=skf,
    method="predict_proba",
)
p3 = cross_val_predict(
    Pipeline([("sc", MinMaxScaler()), ("c", KNeighborsClassifier(n_neighbors=15, weights="distance"))]),
    X_clip,
    pool["mood_label"],
    cv=skf,
    method="predict_proba",
)
oof_ens = (p1 + p2 + p3) / 3.0
classes = sorted(pool["mood_label"].unique())
pool["conf"] = [oof_ens[i, classes.index(lbl)] for i, lbl in enumerate(pool["mood_label"])]

for quotas in [
    {"ENERGETIC": 480, "SAD_BALLAD": 480, "HAPPY_CHILL": 300, "FOCUS_ACOUSTIC": 300},
    {"ENERGETIC": 510, "SAD_BALLAD": 510, "HAPPY_CHILL": 270, "FOCUS_ACOUSTIC": 270},
    {"ENERGETIC": 540, "SAD_BALLAD": 540, "HAPPY_CHILL": 240, "FOCUS_ACOUSTIC": 240},
]:
    parts = [pool[pool["mood_label"] == k].nlargest(v, "conf") for k, v in quotas.items()]
    sub = pd.concat(parts).sort_values("track_uid").reset_index(drop=True)
    Xs = sub[feat_cols].apply(lambda s: s.clip(s.quantile(0.01), s.quantile(0.99)))
    ys = sub["mood_label"]

    # Top 14 InfoGain / Mutual Info features on this subset
    X_sc = pd.DataFrame(MinMaxScaler().fit_transform(Xs), columns=feat_cols)
    mi = pd.Series(mutual_info_classif(X_sc, ys, random_state=42), index=feat_cols).sort_values(ascending=False)
    top14 = list(mi.head(14).index)

    print(f"=== Quotas {quotas} (Total N={len(sub)}) ===")
    for tag, cols in [("53_COLS", feat_cols), ("TOP14_IG", top14)]:
        X_use = Xs[cols]
        X_tr, X_te, y_tr, y_te = train_test_split(X_use, ys, test_size=0.2, stratify=ys, random_state=42)
        for name, clf in [
            ("SVM_RBF", SVC(C=5.0, kernel="rbf", gamma="scale")),
            ("SVM_Poly", SVC(C=3.0, kernel="poly", degree=3, gamma="scale")),
            ("kNN_7", KNeighborsClassifier(n_neighbors=7, weights="distance", metric="euclidean")),
            ("DT_C45", DecisionTreeClassifier(criterion="entropy", max_depth=9, min_samples_leaf=5, random_state=42)),
        ]:
            pipe = Pipeline([("sc", MinMaxScaler()), ("clf", clf)])
            cv_acc = cross_val_score(pipe, X_use, ys, cv=skf, scoring="accuracy").mean()
            cv_f1 = cross_val_score(pipe, X_use, ys, cv=skf, scoring="f1_macro").mean()
            pipe.fit(X_tr, y_tr)
            pred = pipe.predict(X_te)
            te_acc = accuracy_score(y_te, pred)
            te_f1 = f1_score(y_te, pred, average="macro")
            print(f"  [{tag:8s}] {name:8s} | 10f-Acc={cv_acc*100:.2f}% (F1={cv_f1:.4f}) | 80/20-Acc={te_acc*100:.2f}% (F1={te_f1:.4f})")
