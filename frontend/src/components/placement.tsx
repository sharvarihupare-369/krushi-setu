import { useLabels } from "../lib";
export type Area = { id: number; district: string; taluka: string };
export type Placement = { role: string; j: number };
export function PlacementFields({
  areas,
  value,
  change,
  request = false,
}: {
  areas: Area[];
  value: Placement;
  change: (next: Placement) => void;
  request?: boolean;
}) {
  const { label: l } = useLabels();
  const current = areas.find((a) => a.id === value.j);
  return (
    <div className="placement">
      <label>
        {l(request ? "requestedRole" : "officerRole")}
        <select
          value={value.role}
          onChange={(e) => change({ ...value, role: e.target.value })}
        >
          {["field", "taluka", "district"].map((role) => (
            <option value={role} key={role}>
              {l(role)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {l("districtName")}
        <select
          value={current?.district ?? ""}
          onChange={(e) =>
            change({
              ...value,
              j: areas.find((a) => a.district === e.target.value)?.id ?? 0,
            })
          }
        >
          {[...new Set(areas.map((a) => a.district))].map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>
      {value.role !== "district" && (
        <label>
          {l("talukaName")}
          <select
            value={value.j}
            onChange={(e) => change({ ...value, j: Number(e.target.value) })}
          >
            {areas
              .filter((a) => a.district === current?.district)
              .map((a) => (
                <option value={a.id} key={a.id}>
                  {a.taluka}
                </option>
              ))}
          </select>
        </label>
      )}
      {!current && <small role="alert">{l("noAreas")}</small>}
    </div>
  );
}
