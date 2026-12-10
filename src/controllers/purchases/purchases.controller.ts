import { Op } from "sequelize";
import { sequelize } from "../../config/database";
import { AppError } from "../../middlewares/errorHandler";
import {
  Ingredient,
  PurchaseReceipt,
  PurchaseReceiptItem,
  User,
} from "../../models";
import { RECEIPT_TYPES, type ReceiptType } from "../../types/enums";
import { convertToPriceUnit, defaultPriceUnit } from "../../helpers/units";
import type { MeasurementUnit, PriceUnit } from "../../types/enums";
import { applyStockEntry } from "../inventory/inventory.controller";
import { publishLive } from "../../live/hub";
import {
  imageMime,
  readReceiptImage,
  removeReceiptImage,
  saveReceiptImage,
} from "../../helpers/receiptImage";

type PurchaseItemInput = {
  ingredient_id?: number;
  quantity?: number;
  unit_price?: number;
};

type PurchaseInput = {
  type?: string;
  supplier_name?: string;
  ruc?: string | null;
  document_number?: string;
  issued_at?: string;
  image?: string | null;
  items?: PurchaseItemInput[];
};

const round2 = (value: number) => Math.round(value * 100) / 100;

const receiptInclude = [
  { model: User, as: "user", attributes: ["id", "name"] },
  {
    model: PurchaseReceiptItem,
    as: "items",
    include: [
      {
        model: Ingredient,
        as: "ingredient",
        attributes: ["id", "name", "unit", "price_unit"],
      },
    ],
  },
];

const withPhotoFlag = (receipt: PurchaseReceipt) => {
  const json = receipt.toJSON() as Record<string, unknown> & {
    image_path?: string | null;
  };
  const { image_path, ...rest } = json;
  return {
    ...rest,
    has_image: Boolean(image_path),
  };
};

export const listPurchasesController = async () => {
  const rows = await PurchaseReceipt.findAll({
    include: [
      { model: User, as: "user", attributes: ["id", "name"] },
      { model: PurchaseReceiptItem, as: "items" },
    ],
    order: [["issued_at", "DESC"], ["id", "DESC"]],
  });
  return rows.map((row) => withPhotoFlag(row));
};

export const getPurchaseController = async (id: number) => {
  const receipt = await PurchaseReceipt.findByPk(id, { include: receiptInclude });
  if (!receipt) throw new AppError("Comprobante no encontrado", 404);
  return withPhotoFlag(receipt);
};

export const getPurchaseImageController = async (id: number) => {
  const receipt = await PurchaseReceipt.findByPk(id);
  if (!receipt) throw new AppError("Comprobante no encontrado", 404);
  if (!receipt.image_path) throw new AppError("Este comprobante no tiene fotografía", 404);
  const buffer = await readReceiptImage(receipt.image_path);
  return { buffer, mime: imageMime(receipt.image_path) };
};

export const createPurchaseController = async (
  data: PurchaseInput,
  userId: number
) => {
  const type = data.type as ReceiptType;
  if (!RECEIPT_TYPES.includes(type)) {
    throw new AppError("El tipo de comprobante debe ser factura o boleta");
  }
  const supplier = data.supplier_name?.trim() || "";
  if (!supplier) throw new AppError("El proveedor es obligatorio");
  const documentNumber = data.document_number?.trim().toUpperCase() || "";
  const issuedAt = data.issued_at?.trim() || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issuedAt)) {
    throw new AppError("La fecha de emisión no es válida");
  }

  const ruc = data.ruc?.replace(/\D/g, "") || "";
  if (ruc && ruc.length !== 11) {
    throw new AppError("El RUC debe tener 11 dígitos");
  }

  const items = Array.isArray(data.items) ? data.items : [];
  if (!items.length) {
    throw new AppError("Debe agregar al menos un ingrediente");
  }

  // Serie y RUC son opcionales (la foto del comprobante basta).
  // Solo bloqueamos duplicados cuando sí hay número de documento.
  if (documentNumber) {
    const duplicate = await PurchaseReceipt.findOne({
      where: {
        type,
        document_number: documentNumber,
        [Op.and]: [
          ruc
            ? { ruc }
            : {
                ruc: { [Op.or]: [null, ""] },
                supplier_name: { [Op.iLike]: supplier },
              },
        ],
      },
    });
    if (duplicate) {
      throw new AppError("Ya existe un comprobante con esos datos");
    }
  }

  let imagePath: string | null = null;
  if (data.image?.trim()) {
    imagePath = await saveReceiptImage(data.image.trim());
  }

  try {
    const created = await sequelize.transaction(async (t) => {
      const receipt = await PurchaseReceipt.create(
        {
          type,
          supplier_name: supplier,
          ruc: ruc || null,
          document_number: documentNumber || null,
          issued_at: issuedAt,
          total: 0,
          image_path: imagePath,
          user_id: userId,
        },
        { transaction: t }
      );

      const seen = new Set<number>();
      let total = 0;
      const reason = documentNumber
        ? `Compra ${type} ${documentNumber}`
        : `Compra ${type} ${supplier}`;

      for (const raw of items) {
        const ingredientId = Number(raw.ingredient_id);
        const quantity = Number(raw.quantity);
        const unitPrice = Number(raw.unit_price);
        if (!ingredientId) throw new AppError("Hay un ingrediente sin seleccionar");
        if (seen.has(ingredientId)) {
          throw new AppError("No repitas el mismo ingrediente en el comprobante");
        }
        seen.add(ingredientId);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new AppError("Las cantidades deben ser mayores que cero");
        }
        if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
          throw new AppError("Los precios unitarios deben ser mayores que cero");
        }

        const ingredient = await Ingredient.findByPk(ingredientId, {
          transaction: t,
        });
        if (!ingredient) throw new AppError("Ingrediente no encontrado", 404);
        const priceUnit = (ingredient.price_unit ||
          defaultPriceUnit(ingredient.unit)) as PriceUnit;
        const comparable = convertToPriceUnit(
          quantity,
          ingredient.unit as MeasurementUnit,
          priceUnit
        );
        if (comparable == null) {
          throw new AppError(
            `No se puede calcular el importe de ${ingredient.name}`
          );
        }
        const lineTotal = round2(comparable * unitPrice);
        total += lineTotal;

        await PurchaseReceiptItem.create(
          {
            purchase_receipt_id: receipt.id,
            ingredient_id: ingredient.id,
            quantity,
            unit: ingredient.unit,
            price_unit: priceUnit,
            unit_price: unitPrice,
            line_total: lineTotal,
          },
          { transaction: t }
        );

        await applyStockEntry(
          {
            ingredient_id: ingredient.id,
            quantity,
            unit_price: unitPrice,
            reason,
            purchase_receipt_id: receipt.id,
          },
          userId,
          t
        );
      }

      receipt.total = round2(total);
      await receipt.save({ transaction: t });
      return receipt.id;
    });

    publishLive("inventory");
    return getPurchaseController(created);
  } catch (error) {
    await removeReceiptImage(imagePath);
    throw error;
  }
};
