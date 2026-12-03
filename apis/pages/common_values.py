from psycopg import sql


def get_units(conn, schema_name: str) -> list[dict]:
    rows = conn.execute(
        sql.SQL("SELECT * FROM {}.units ORDER BY id").format(
            sql.Identifier(schema_name)
        )
    ).fetchall()
    return [
        {
            "id": row[0],
            "unit_name": row[1],
            "symbol": row[2],
            "type": row[3],
        }
        for row in rows
    ]