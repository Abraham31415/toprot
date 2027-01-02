"""Reference values for the "Factors associated with an outcome" table: statsmodels for the odds ratios, SciPy for chi-square, and every
possible table worked through one by one for Fisher's exact test with more than two rows. The data are made up.
Run: python scripts/gen_factors_reference.py > src/lib/datastudio/__tests__/factors-reference.json"""
import itertools, json, math
import numpy as np, pandas as pd, scipy, scipy.stats as st, statsmodels, statsmodels.formula.api as smf

rng = np.random.default_rng(20270102)
n = 320
age = np.round(rng.normal(52, 13, n)).clip(18, 90)
sex = rng.choice(["Female", "Male"], n)
region = rng.choice(["Central", "East", "North", "West"], n, p=[0.45, 0.3, 0.2, 0.05])
smoker = (rng.random(n) < 0.25).astype(float)
water = rng.choice(["Piped", "Well", "River"], n, p=[0.6, 0.37, 0.03])
lp = -3.2 + 0.035 * age + 0.5 * (sex == "Male") + 0.7 * smoker + 0.4 * (region == "North")
y = (rng.random(n) < 1 / (1 + np.exp(-lp))).astype(float)
y[water == "River"] = 0  # no one in this small category has the outcome
d = pd.DataFrame(dict(y=y, age=age, sex=sex, region=region, smoker=smoker, water=water))
d.loc[rng.choice(n, 14, replace=False), "age"] = np.nan
d.loc[rng.choice(n, 9, replace=False), "smoker"] = np.nan
d.loc[rng.choice(n, 5, replace=False), "y"] = np.nan

def ors(m):
    ci = m.conf_int()
    return {k: [float(np.exp(m.params[k])), float(np.exp(ci.loc[k, 0])), float(np.exp(ci.loc[k, 1])), float(m.pvalues[k])] for k in m.params.index if k != "Intercept"}

fit = lambda f, data: smf.logit(f, data=data).fit(disp=0, tol=1e-12, maxiter=200)
def chi(c):
    t = pd.crosstab(d[c], d["y"]); r = st.chi2_contingency(t, correction=False)
    return {"table": t.values.tolist(), "chi2": r[0], "df": int(r[2]), "p": r[1]}

# What the app fits: the people in the category where no one has the outcome are set aside first.
REGION = 'C(region, Treatment("East"))'
use = d[["y", "age", "sex", "region", "water"]].dropna(); kept = use[use.water != "River"]
adj = fit(f"y ~ age + C(sex) + {REGION} + C(water)", kept)
w = adj.wald_test_terms(scalar=True).table
same = d[["y", "age", "sex"]].dropna()

def brute(t):
    rows = [a + b for a, b in t]; m = sum(a for a, _ in t); total = math.comb(sum(rows), m)
    ways = lambda xs: math.prod(math.comb(r, x) for r, x in zip(rows, xs))
    obs, p = ways([a for a, _ in t]), 0
    for head in itertools.product(*[range(min(r, m) + 1) for r in rows[:-1]]):
        last = m - sum(head)
        if 0 <= last <= rows[-1]:
            k = ways((*head, last))
            if k <= obs * (1 + 1e-7): p += k
    return p / total

tables = [[[3, 1], [2, 8], [0, 7]], [[10, 2], [3, 5], [4, 4], [0, 6]], [[1, 20], [2, 30], [6, 12]], [[4, 40], [1, 3], [3, 2], [0, 9], [2, 11]], [[5, 0], [1, 4]]]
num = lambda s: [None if pd.isna(v) else (float(v) if not isinstance(v, str) else v) for v in s]
print(json.dumps({
    "versions": {"statsmodels": statsmodels.__version__, "scipy": scipy.__version__}, "data": {c: num(d[c]) for c in d},
    "crude": {"age": ors(fit("y ~ age", d)), "sex": ors(fit("y ~ C(sex)", d)), "region": ors(fit(f"y ~ {REGION}", d)), "smoker": ors(fit("y ~ C(smoker)", d))},
    "chi": {c: chi(c) for c in ["sex", "region", "smoker"]}, "fisher_water": brute([[int(b), int(a)] for a, b in pd.crosstab(d.water, d.y).values]),
    "adjusted": ors(adj), "adjusted_n": int(adj.nobs), "adjusted_events": int(kept.y.sum()), "set_aside": int(len(use) - len(kept)),
    "adjusted_llr": float(adj.llr), "adjusted_terms": {k: float(w.loc[k, "pvalue"]) for k in w.index if k != "Intercept"},
    "same_rows": {"n": len(same), "age": ors(fit("y ~ age", same)), "sex": ors(fit("y ~ C(sex)", same))},
    "fisher": [{"table": t, "p": brute(t)} for t in tables],
}))
