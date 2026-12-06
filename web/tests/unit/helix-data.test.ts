import { describe, expect, it } from "vitest";

import {
  buildHelixModel,
  clientRanking,
  clientTopFeatures,
  compactModel,
  demoClientFor,
  helixScale,
  latestScan,
  pickDemoClient,
  toHelixClient,
  type HelixClient,
} from "@/components/landing/helix-data";

const ranking = [
  { feature: "wc", mean_abs_shap: 0.69 },
  { feature: "aerobicGoal", mean_abs_shap: 0.31 },
  { feature: "agility", mean_abs_shap: 0.18 },
  { feature: "sex_encoded", mean_abs_shap: 0 },
];

const client: HelixClient = {
  clientId: "c_1",
  number: 7,
  inputs: [
    { feature: "wc", value: 0.86, shap: -0.41 },
    { feature: "aerobicGoal", value: 464.5, shap: 0.33 },
    { feature: "sex_encoded", value: 1, shap: 0 },
  ],
};

describe("helixScale", () => {
  it("is the top global importance when no contribution is larger", () => {
    expect(helixScale(ranking, client)).toBe(0.69);
    expect(helixScale(ranking, null)).toBe(0.69);
  });

  it("is the largest contribution by absolute size when that is larger", () => {
    const large = { ...client, inputs: [{ feature: "agility", value: 3, shap: -1.2 }] };
    expect(helixScale(ranking, large)).toBe(1.2);
  });

  it("never divides by zero", () => {
    expect(helixScale([{ feature: "a", mean_abs_shap: 0 }], null)).toBe(1);
    expect(helixScale([], null)).toBe(1);
  });
});

describe("buildHelixModel", () => {
  it("puts both states on one scale in years, so lengths compare across the morph", () => {
    const large = { ...client, inputs: [...client.inputs, { feature: "agility", value: 3, shap: -1.38 }] };
    const model = buildHelixModel(ranking, large);
    expect(model.scale).toBe(1.38);
    const wc = model.data.find((datum) => datum.feature === "wc")!;
    expect(wc.globalLength).toBeCloseTo(0.5, 12);
    expect(wc.clientLength).toBeCloseTo(-0.41 / 1.38, 12);
    expect(model.data.find((datum) => datum.feature === "agility")!.clientLength).toBeCloseTo(-1, 12);
  });

  it("keeps the contribution in years alongside the scaled length, so the 0.01 year threshold needs no scale", () => {
    const model = buildHelixModel(ranking, client);
    for (const datum of model.data) {
      if (datum.contribution !== null) {
        expect(Math.abs(datum.clientLength! * model.scale - datum.contribution)).toBeLessThan(1e-9);
      }
    }
  });

  it("keeps the sign of each contribution", () => {
    const model = buildHelixModel(ranking, client);
    expect(model.data.find((datum) => datum.feature === "wc")!.contribution).toBe(-0.41);
    expect(model.data.find((datum) => datum.feature === "aerobicGoal")!.contribution).toBe(0.33);
    expect(model.data.find((datum) => datum.feature === "aerobicGoal")!.clientLength).toBeGreaterThan(0);
  });

  it("orders by global importance and ranks from zero, whatever order the ranking arrives in", () => {
    const model = buildHelixModel([...ranking].reverse(), null);
    expect(model.data.map((datum) => datum.feature)).toEqual(["wc", "aerobicGoal", "agility", "sex_encoded"]);
    expect(model.data.map((datum) => datum.rank)).toEqual([0, 1, 2, 3]);
    expect(model.data[0]!.globalLength).toBe(1);
    expect(model.data[3]!.globalLength).toBe(0);
  });

  it("gives an input the client has no attribution for a contribution of zero and no value", () => {
    const agility = buildHelixModel(ranking, client).data.find((datum) => datum.feature === "agility")!;
    expect(agility.contribution).toBe(0);
    expect(agility.clientLength).toBe(0);
    expect(agility.value).toBeNull();
  });

  it("leaves the client state empty without a client", () => {
    const model = buildHelixModel(ranking, null);
    expect(model.client).toBeNull();
    expect(model.data.every((datum) => datum.contribution === null && datum.clientLength === null && datum.value === null)).toBe(true);
  });
});

describe("clientTopFeatures", () => {
  it("ranks the client's contributions by absolute size", () => {
    expect(clientTopFeatures(buildHelixModel(ranking, client).data, 2)).toEqual(["wc", "aerobicGoal"]);
  });

  it("is empty without a client", () => {
    expect(clientTopFeatures(buildHelixModel(ranking, null).data, 5)).toEqual([]);
  });
});

describe("clientRanking", () => {
  it("orders every input by the client's absolute contribution, either sign, largest first", () => {
    // wc lowers by 0.41, aerobicGoal raises by 0.33; agility and sex_encoded contribute nothing.
    expect(clientRanking(buildHelixModel(ranking, client).data)).toEqual(["wc", "aerobicGoal", "agility", "sex_encoded"]);
    const flipped = { ...client, inputs: [{ feature: "agility", value: 3, shap: -0.5 }, ...client.inputs] };
    expect(clientRanking(buildHelixModel(ranking, flipped).data)).toEqual(["agility", "wc", "aerobicGoal", "sex_encoded"]);
  });

  it("breaks ties by global rank, whatever order the data arrives in", () => {
    const tied = {
      ...client,
      inputs: [
        { feature: "sex_encoded", value: 1, shap: 0.2 },
        { feature: "agility", value: 3, shap: -0.2 },
      ],
    };
    const data = buildHelixModel(ranking, tied).data;
    expect(clientRanking(data)).toEqual(["agility", "sex_encoded", "wc", "aerobicGoal"]);
    expect(clientRanking([...data].reverse())).toEqual(["agility", "sex_encoded", "wc", "aerobicGoal"]);
  });

  it("starts with the same features as clientTopFeatures, and is empty without a client", () => {
    const data = buildHelixModel(ranking, client).data;
    expect(clientRanking(data).slice(0, 2)).toEqual(clientTopFeatures(data, 2));
    expect(clientRanking(buildHelixModel(ranking, null).data)).toEqual([]);
  });
});

describe("pickDemoClient", () => {
  const clients = [
    { client_id: "a", number: 1, latest_gap: -3 },
    { client_id: "b", number: 2, latest_gap: 2 },
    { client_id: "c", number: 3, latest_gap: 6 },
    { client_id: "d", number: 4, latest_gap: 1 },
  ];

  it("takes the client closest to the median latest gap", () => {
    // Median of -3, 1, 2 and 6 is 1.5: b and d are both 0.5 away, and b has the lower number.
    expect(pickDemoClient(clients)?.client_id).toBe("b");
    expect(pickDemoClient(clients.slice(0, 3))?.client_id).toBe("b");
  });

  it("breaks a tie on the lower display number, in any input order", () => {
    expect(pickDemoClient([...clients].reverse())?.client_id).toBe("b");
  });

  it("returns null for no clients", () => {
    expect(pickDemoClient([])).toBeNull();
  });
});

describe("toHelixClient and demoClientFor", () => {
  const scan = (scanned_on: string | null, shap: number) => ({
    scanned_on,
    prediction: { attributions: [{ feature: "wc", value: 0.9, shap, imputed: false }] },
  });

  it("takes the latest dated scan and drops everything but feature, value and contribution", () => {
    const detail = { client_id: "c_1", number: 7, scans: [scan("2025-01-01", 1), scan("2025-06-01", 2), scan(null, 3)] };
    expect(latestScan(detail.scans)?.scanned_on).toBe("2025-06-01");
    expect(toHelixClient(detail)).toEqual({ clientId: "c_1", number: 7, inputs: [{ feature: "wc", value: 0.9, shap: 2 }] });
  });

  it("is null when the client has no scan or no attributions", () => {
    expect(toHelixClient({ client_id: "c", number: 1, scans: [] })).toBeNull();
    expect(toHelixClient({ client_id: "c", number: 1, scans: [{ scanned_on: null, prediction: { attributions: [] } }] })).toBeNull();
  });

  it("builds the second state for the synthetic demo data only", () => {
    expect(demoClientFor("synthetic_demo", client)).toBe(client);
    expect(demoClientFor("private", client)).toBeNull();
  });

  it("falls back to global importance when the client data is missing", () => {
    expect(demoClientFor("synthetic_demo", null)).toBeNull();
    expect(demoClientFor("synthetic_demo", undefined)).toBeNull();
    expect(demoClientFor("synthetic_demo", { ...client, inputs: [] })).toBeNull();
    expect(buildHelixModel(ranking, demoClientFor("private", client)).client).toBeNull();
  });
});

describe("compactModel", () => {
  it("rounds the figures to four decimals and drops the raw inputs, keeping sign and order", () => {
    const compact = compactModel(
      buildHelixModel([{ feature: "wc", mean_abs_shap: 0.691246666 }], {
        ...client,
        inputs: [{ feature: "wc", value: 0.860489023, shap: -0.409051022 }],
      }),
    );
    expect(compact.data[0]).toMatchObject({ importance: 0.6912, globalLength: 1, contribution: -0.4091, value: 0.8605 });
    expect(compact.client).toEqual({ clientId: "c_1", number: 7, inputs: [] });
    expect(compactModel(buildHelixModel(ranking, null)).client).toBeNull();
  });
});
