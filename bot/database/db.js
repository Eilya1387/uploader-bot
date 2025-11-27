import sqlite3 from "sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class Database {
  constructor() {
    this.db = new sqlite3.Database(path.join(__dirname, "uploader.db"));
    this.init();
  }

  init() {
    const queries = [
      `CREATE TABLE IF NOT EXISTS upload_groups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        public_id TEXT UNIQUE,
        created_by INTEGER,
        views INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`,

      `CREATE TABLE IF NOT EXISTS upload_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        group_id INTEGER,
        file_id TEXT,
        file_type TEXT,
        position INTEGER,
        FOREIGN KEY (group_id) REFERENCES upload_groups(id)
      )`
    ];

    queries.forEach((query) => {
      this.db.run(query, (err) => {
        if (err) console.error("Database error:", err);
      });
    });
  }

  safeQuery(query, params = []) {
    return new Promise((resolve, reject) => {
      this.db.all(query, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  async createUploadGroup(publicId, createdBy) {
    const query = `INSERT INTO upload_groups (public_id, created_by, views) VALUES (?, ?, 0)`;
    await this.safeQuery(query, [publicId, createdBy]);
    const rows = await this.safeQuery(
      `SELECT id FROM upload_groups WHERE public_id = ?`,
      [publicId]
    );
    return rows[0]?.id;
  }

  async addUploadFile(groupId, fileId, fileType, position) {
    const query = `INSERT INTO upload_files (group_id, file_id, file_type, position) VALUES (?, ?, ?, ?)`;
    return this.safeQuery(query, [groupId, fileId, fileType, position]);
  }

  async getUploadGroupByPublicId(publicId) {
    const groups = await this.safeQuery(
      `SELECT * FROM upload_groups WHERE public_id = ?`,
      [publicId]
    );
    return groups[0];
  }

  async getFilesByGroupId(groupId) {
    return this.safeQuery(
      `SELECT * FROM upload_files WHERE group_id = ? ORDER BY position ASC`,
      [groupId]
    );
  }

  async incrementViewCount(groupId) {
    const query = `UPDATE upload_groups SET views = views + 1 WHERE id = ?`;
    return this.safeQuery(query, [groupId]);
  }
}

const db = new Database();
export default db;
