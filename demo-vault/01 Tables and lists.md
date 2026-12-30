# Tables and lists

Every `TABLE` and `LIST` result longer than the smallest **Items per page** choice gets page controls. All the views below read the 120 numbers in [Numbers](<./Materials/01 Tables and lists/Numbers.md>).

The controls are **First**, **Previous**, the nearby page numbers, **Next** and **Last**, a page-size dropdown and a page box. Press `Enter` in the box to jump. The line below them shows the total. They sit below each view by default; **Controls position** in the [settings](<./02 Settings.md>) moves them above it, or shows them in both places.

## A DQL table

```dataview
TABLE WITHOUT ID item AS "Number"
WHERE file.name = "Numbers"
FLATTEN numbers AS item
```

## A DQL list

```dataview
LIST WITHOUT ID item
WHERE file.name = "Numbers"
FLATTEN numbers AS item
```

## `dv.table` and `dv.list`

Views drawn from `dataviewjs` are paged the same way.

```dataviewjs
const rows = Array.from({ length: 120 }, (_, index) => [index + 1, (index + 1) ** 2]);
dv.table(['Number', 'Square'], rows);
```

## When the notes change

When a note a view reads changes, `Dataview` draws the view again, and it stays on the page you were reading. If that page no longer exists because the result got shorter, it shows the last page instead.

A `dataviewjs` block runs its whole script again, and each view in it keeps its page by its place: the second `dv.table` of the new run opens where the second `dv.table` was. A view in an inline `$=` query, or in an element the script made itself, starts again on page 1.

## What stays as it was

`TASK` and `CALENDAR` queries are not paged. A query with an error shows `Dataview`'s own message.
