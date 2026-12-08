import { describe, expect, test } from "bun:test";
import type { FormFieldDef } from "./forms";
import { sameStudentWhere } from "./register";

const schema: FormFieldDef[] = [
  {
    id: "branch",
    type: "dropdown",
    label: "Branch",
    required: true,
    options: ["CSE", "ECE"],
  },
  {
    id: "year",
    type: "dropdown",
    label: "Year of study",
    required: true,
    options: ["1st", "2nd"],
    firstYearUsn: { option: "1st", branchFieldId: "branch" },
  },
];

describe("sameStudentWhere", () => {
  test("a USN matches on its own, any branch", () => {
    expect(
      sameStudentWhere("4JK24CS014", schema, { branch: "CSE", year: "2nd" }),
    ).toEqual({ usn: { equals: "4JK24CS014", mode: "insensitive" } });
  });

  test("a Roll No-Section matches only in the same branch", () => {
    expect(
      sameStudentWhere("014-A", schema, { branch: "ECE", year: "1st" }),
    ).toEqual({
      usn: { equals: "014-A", mode: "insensitive" },
      responses: { path: ["branch"], equals: "ECE" },
    });
  });

  test("a Roll No-Section with no branch answer matches on its own", () => {
    expect(sameStudentWhere("014-A", schema, { year: "1st" })).toEqual({
      usn: { equals: "014-A", mode: "insensitive" },
    });
  });
});
