// One shared PrismaClient for the whole application.
// Each PrismaClient opens its own connection pool, so creating one per request
// would quickly exhaust PostgreSQL connections.
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

module.exports = prisma;
