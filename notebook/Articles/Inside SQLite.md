# Inside SQLite

A database can be a single ordinary file. The first sixteen bytes of that file introduce it to the reader.

## A quick inspection

```sh
head -c 16 notebook.db
```

Past the header, the file is organized into pages. A B-tree maps a row identifier to a record, so finding one entry only involves a handful of pages.

## The cost of an index

Every extra index is another tree that has to change on a write. Start with a real query and look at its plan.

```sql
EXPLAIN QUERY PLAN
SELECT title FROM posts WHERE published = 1;
```
