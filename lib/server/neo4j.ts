import neo4j, { type Driver } from "neo4j-driver";

let driver: Driver | null = null;

function optional(name: string): string | undefined {
  const v = process.env[name];
  return v && v.length > 0 ? v : undefined;
}

/** Returns null when Neo4j env is incomplete — graph features noop. */
export function getOptionalNeo4jDriver(): Driver | null {
  const uri = optional("NEO4J_URI");
  const username = optional("NEO4J_USERNAME");
  const password = optional("NEO4J_PASSWORD");
  if (!uri || !username || !password) return null;

  if (!driver) {
    driver = neo4j.driver(uri, neo4j.auth.basic(username, password));
  }
  return driver;
}

export function getNeo4jDatabaseName(): string {
  return optional("NEO4J_DATABASE") ?? "neo4j";
}
