import { DataTypes } from "sequelize";

export const DATASET_STATUSES = ["draft", "importing", "ready", "failed", "archived"];
export const ROLES = ["analyst", "admin"];

const quoted = (values) => values.map((value) => `'${value}'`).join(", ");

export function defineModels(sequelize) {
  const User = sequelize.define("User", {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    email: { type: DataTypes.STRING, allowNull: false, unique: true, validate: { isEmail: true } },
    displayName: { type: DataTypes.STRING, allowNull: false, validate: { notEmpty: true } },
    passwordSalt: { type: DataTypes.STRING, allowNull: false },
    passwordHash: { type: DataTypes.STRING, allowNull: false },
    role: {
      type: `VARCHAR(16) CHECK ("role" IN (${quoted(ROLES)}))`, allowNull: false, defaultValue: "analyst",
      validate: { isIn: [ROLES] },
    },
    enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  }, { tableName: "users", timestamps: false });

  const AuthToken = sequelize.define("AuthToken", {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    revokedAt: { type: DataTypes.DATE, allowNull: true },
  }, { tableName: "auth_tokens", timestamps: false });

  const Dataset = sequelize.define("Dataset", {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING, allowNull: false, unique: true, validate: { notEmpty: true } },
    description: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    status: {
      type: `VARCHAR(16) CHECK ("status" IN (${quoted(DATASET_STATUSES)}))`, allowNull: false, defaultValue: "draft",
      validate: { isIn: [DATASET_STATUSES] },
    },
  }, { tableName: "datasets" });

  const Category = sequelize.define("Category", {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING, allowNull: false, unique: true, validate: { notEmpty: true } },
  }, { tableName: "categories", timestamps: false });

  const Product = sequelize.define("Product", {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING, allowNull: false, validate: { notEmpty: true } },
    unitPrice: {
      type: "DECIMAL(10,2) CHECK (\"unitPrice\" > 0)", allowNull: false,
      validate: { isDecimal: true, min: 0.01 },
    },
  }, { tableName: "products", timestamps: false });

  const Sale = sequelize.define("Sale", {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    city: { type: DataTypes.STRING, allowNull: false, validate: { notEmpty: true } },
    soldAt: { type: DataTypes.DATEONLY, allowNull: false },
    quantity: {
      type: "INTEGER CHECK (\"quantity\" >= 1)", allowNull: false,
      validate: { isInt: true, min: 1 },
    },
    amount: {
      type: "DECIMAL(12,2) CHECK (\"amount\" > 0)", allowNull: false,
      validate: { isDecimal: true, min: 0.01 },
    },
  }, {
    tableName: "sales",
    timestamps: false,
    // Chosen from measurements (docs/packages/dbp.md). Every query on sales names one dataset, so each
    // index starts with datasetId. The last columns let some queries read only the index.
    indexes: [
      { name: "sales_dataset_sold_at", fields: ["datasetId", "soldAt"] },
      { name: "sales_dataset_city", fields: ["datasetId", "city", "soldAt", "amount"] },
      { name: "sales_dataset_product", fields: ["datasetId", "productId", "soldAt", "amount"] },
    ],
  });

  const SavedAnalysis = sequelize.define("SavedAnalysis", {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING, allowNull: false, validate: { notEmpty: true } },
    config: { type: DataTypes.JSON, allowNull: false },
  }, {
    tableName: "saved_analyses",
    indexes: [{ unique: true, fields: ["ownerId", "name"] }],
  });

  const required = (name) => ({ name, allowNull: false });

  User.hasMany(AuthToken, { foreignKey: required("userId"), onDelete: "CASCADE" });
  AuthToken.belongsTo(User, { foreignKey: required("userId"), onDelete: "CASCADE" });

  User.hasMany(SavedAnalysis, { as: "analyses", foreignKey: required("ownerId"), onDelete: "CASCADE" });
  SavedAnalysis.belongsTo(User, { as: "owner", foreignKey: required("ownerId"), onDelete: "CASCADE" });

  Dataset.hasMany(SavedAnalysis, { foreignKey: required("datasetId"), onDelete: "RESTRICT" });
  SavedAnalysis.belongsTo(Dataset, { foreignKey: required("datasetId"), onDelete: "RESTRICT" });

  Dataset.hasMany(Sale, { foreignKey: required("datasetId"), onDelete: "RESTRICT" });
  Sale.belongsTo(Dataset, { foreignKey: required("datasetId"), onDelete: "RESTRICT" });

  Category.hasMany(Product, { foreignKey: required("categoryId"), onDelete: "RESTRICT" });
  Product.belongsTo(Category, { foreignKey: required("categoryId"), onDelete: "RESTRICT" });

  Product.hasMany(Sale, { foreignKey: required("productId"), onDelete: "RESTRICT" });
  Sale.belongsTo(Product, { foreignKey: required("productId"), onDelete: "RESTRICT" });

  return { User, AuthToken, Dataset, Category, Product, Sale, SavedAnalysis };
}
