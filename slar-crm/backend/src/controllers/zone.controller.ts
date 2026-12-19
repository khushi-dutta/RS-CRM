import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/clients';
import { HttpError } from '../utils/access';

/** A zone's area is a list of at least three [lat, lng] corners. */
const assertCorners = (coordinates: any) => {
  const valid = Array.isArray(coordinates) && coordinates.length >= 3 && coordinates.every((c) =>
    Array.isArray(c) && c.length === 2 && c.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    Math.abs(c[0]) <= 90 && Math.abs(c[1]) <= 180);
  if (!valid) throw new HttpError(400, 'INVALID_GEOJSON', 'The zone area needs at least three valid [lat, lng] corners');
};

const requiredName = (value: any, label: string) => {
  const text = String(value ?? '').trim();
  if (!text) throw new HttpError(400, 'VALIDATION_ERROR', `${label} is required`);
  return text;
};

export const listZones = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const zones = await prisma.zone.findMany({
      include: {
        _count: {
          select: { users: { where: { role: 'SALESPERSON', isActive: true } } }
        }
      }
    });
    
    // Map _count to salespersonCount for the frontend
    const mapped = zones.map((z: any) => ({
      ...z,
      salespersonCount: z._count.users,
      _count: undefined
    }));
    
    res.json({ success: true, data: mapped });
  } catch (err) { next(err); }
};

export const createZone = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { coordinates, parentZoneId } = req.body;
    const name = requiredName(req.body.name, 'Zone name');
    const city = requiredName(req.body.city, 'City');
    assertCorners(coordinates);

    const zone = await prisma.zone.create({
      data: { name, coordinates, city, parentZoneId }
    });
    res.status(201).json({ success: true, data: zone });
  } catch (err) { next(err); }
};

export const updateZone = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name, coordinates, city, parentZoneId } = req.body;
    if (coordinates !== undefined) assertCorners(coordinates);

    const zone = await prisma.zone.update({
      where: { id: req.params.id },
      data: {
        ...(name !== undefined && { name: requiredName(name, 'Zone name') }),
        ...(coordinates !== undefined && { coordinates }),
        ...(city !== undefined && { city: requiredName(city, 'City') }),
        ...(parentZoneId !== undefined && { parentZoneId })
      }
    });
    res.json({ success: true, data: zone });
  } catch (err) { next(err); }
};

export const deleteZone = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const activeSalespersons = await prisma.user.count({
      where: { zoneId: req.params.id, role: 'SALESPERSON', isActive: true }
    });

    if (activeSalespersons > 0) {
      return res.status(400).json({ 
        success: false, 
        error: { code: 'ZONE_IN_USE', message: 'Cannot delete zone with active salespersons assigned to it.' } 
      });
    }

    await prisma.zone.delete({ where: { id: req.params.id } });
    res.json({ success: true, data: { deleted: true } });
  } catch (err) { next(err); }
};

export const getZoneSalespersons = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const salespersons = await prisma.user.findMany({
      where: { zoneId: req.params.id, role: 'SALESPERSON' },
      select: { id: true, name: true, email: true, phone: true, isActive: true, lastLoginAt: true }
    });
    res.json({ success: true, data: salespersons });
  } catch (err) { next(err); }
};
