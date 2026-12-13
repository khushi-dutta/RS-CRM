import { NextFunction, Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/auth';
import { getSurveyForm, saveSurvey } from '../services/fulfilment.service';

export const saveSiteSurvey = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await saveSurvey(req.user!, req.body) });
  } catch (err) { next(err); }
};

export const getSiteSurvey = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getSurveyForm(req.user!, req.params.customerId) });
  } catch (err) { next(err); }
};
