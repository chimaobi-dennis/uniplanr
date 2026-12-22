/** Staff roles an owner can hand out from the console. `owner` is deliberately absent: a second owner is a database change, not a form. "student" removes staff access. */
export const ASSIGNABLE_ROLES = ["advisor", "support", "content_editor", "catalog_contributor", "catalog_manager", "admin", "student"] as const;
