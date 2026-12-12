// Composition root: the one place where objects are created and connected.
// Repositories get Prisma, services get repositories, controllers get services.
// Nothing else in the app uses `new` on these classes, so swapping a
// dependency (e.g. a fake repository in a test) only means changing this file.
const env = require("./config/env");
const prisma = require("./config/prisma");

const SalesRepRepository = require("./repositories/salesRep.repository");
const BeatRepository = require("./repositories/beat.repository");
const VisitRepository = require("./repositories/visit.repository");
const OutletRepository = require("./repositories/outlet.repository");
const ProductRepository = require("./repositories/product.repository");
const OrderRepository = require("./repositories/order.repository");

const BeatPlanService = require("./services/beatPlan.service");
const VisitService = require("./services/visit.service");
const OrderService = require("./services/order.service");
const OrderNoteService = require("./services/orderNote.service");

const GeminiOrderNoteParser = require("./llm/geminiOrderNoteParser");

const BeatPlanController = require("./controllers/beatPlan.controller");
const VisitController = require("./controllers/visit.controller");
const OrderController = require("./controllers/order.controller");
const OrderNoteController = require("./controllers/orderNote.controller");

// Repositories
const salesRepRepository = new SalesRepRepository(prisma);
const beatRepository = new BeatRepository(prisma);
const visitRepository = new VisitRepository(prisma);
const outletRepository = new OutletRepository(prisma);
const productRepository = new ProductRepository(prisma);

// AI provider for order notes. To switch provider, construct a different
// class with the same parse() contract here; nothing else changes.
const orderNoteParser = new GeminiOrderNoteParser(env.orderNoteParser);

/**
 * Runs `work` inside ONE database transaction. Fresh repositories are created
 * on the transaction client (tx), so every query they run belongs to that
 * transaction. If `work` throws, Prisma rolls back everything it wrote.
 */
function runInTransaction(work) {
  return prisma.$transaction((tx) =>
    work({
      productRepository: new ProductRepository(tx),
      outletRepository: new OutletRepository(tx),
      orderRepository: new OrderRepository(tx),
    })
  );
}

// Services
const beatPlanService = new BeatPlanService({
  salesRepRepository,
  beatRepository,
  visitRepository,
  utcOffsetMinutes: env.businessUtcOffsetMinutes,
});
const visitService = new VisitService({ salesRepRepository, outletRepository, visitRepository });
const orderService = new OrderService({
  salesRepRepository,
  outletRepository,
  visitRepository,
  runInTransaction,
  utcOffsetMinutes: env.businessUtcOffsetMinutes,
});
const orderNoteService = new OrderNoteService({ salesRepRepository, productRepository, orderNoteParser });

// Controllers
const beatPlanController = new BeatPlanController({ beatPlanService });
const visitController = new VisitController({ visitService });
const orderController = new OrderController({ orderService });
const orderNoteController = new OrderNoteController({ orderNoteService });

module.exports = {
  beatPlanController,
  visitController,
  orderController,
  orderNoteController,
};
