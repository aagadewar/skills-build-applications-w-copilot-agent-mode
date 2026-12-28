import { Activity, Team, User, Workout } from '../models/index.js';
import mongoose from 'mongoose';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

type ActivityInput = {
  userId?: unknown;
  teamId?: unknown;
  type?: unknown;
  minutes?: unknown;
};

type TeamInput = {
  name?: unknown;
  mascot?: unknown;
  members?: unknown;
};

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(input: unknown) {
  const body = (input ?? {}) as ActivityInput;
  if (!body.userId || !body.teamId || typeof body.type !== 'string' || !body.type.trim()) {
    throw httpError(400, 'userId, teamId, and type are required');
  }
  if (typeof body.minutes !== 'number' || !Number.isFinite(body.minutes) || body.minutes <= 0) {
    throw httpError(400, 'minutes must be a positive number');
  }

  const userId = String(body.userId);
  const teamId = String(body.teamId);
  if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(teamId)) {
    throw httpError(400, 'Invalid user or team ID');
  }

  const [user, team] = await Promise.all([
    User.findById(userId).lean(),
    Team.findById(teamId).lean(),
  ]);
  if (!user || !team) throw httpError(404, 'User or team not found');

  return Activity.create({
    user: userId,
    team: teamId,
    type: body.type.trim(),
    minutes: body.minutes,
    points: body.minutes,
    occurredAt: new Date(),
  });
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(input: unknown) {
  const body = (input ?? {}) as TeamInput;
  if (typeof body.name !== 'string' || !body.name.trim()) {
    throw httpError(400, 'Team name is required');
  }
  if (typeof body.mascot !== 'string' || !body.mascot.trim()) {
    throw httpError(400, 'Team mascot is required');
  }

  let members: string[] = [];
  if (body.members !== undefined) {
    if (!Array.isArray(body.members)) throw httpError(400, 'Team members must be an array');
    members = body.members.map((member) => String(member));
    if (members.some((member) => !mongoose.isValidObjectId(member))) {
      throw httpError(400, 'Invalid team member ID');
    }
  }
  if (members.length > 0) {
    const count = await User.countDocuments({ _id: { $in: members } });
    if (count !== members.length) throw httpError(404, 'One or more team members were not found');
  }

  const team = await Team.create({
    name: body.name.trim(),
    mascot: body.mascot.trim(),
    members,
  });
  if (members.length > 0) {
    await User.updateMany({ _id: { $in: members } }, { $set: { team: team._id } });
  }
  return team;
}

export async function getLeaderboard() {
  const totals = await Activity.aggregate([
    { $group: { _id: '$team', totalPoints: { $sum: '$points' } } },
    { $lookup: { from: Team.collection.name, localField: '_id', foreignField: '_id', as: 'team' } },
    { $unwind: '$team' },
    { $project: { _id: 0, teamName: '$team.name', totalPoints: 1 } },
    { $sort: { totalPoints: -1, teamName: 1 } },
  ]);
  return totals.map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(userEmail: string) {
  const user = await User.findOne({ email: userEmail }).lean();
  if (!user) throw httpError(404, 'User not found');

  const recentActivity = await Activity.findOne({ user: user._id }).sort({ occurredAt: -1 }).lean();
  const focus = recentActivity?.type === 'run'
    ? 'endurance'
    : recentActivity?.type === 'strength'
      ? 'strength'
      : typeof user.fitnessGoal === 'string'
        ? user.fitnessGoal
        : 'mobility';

  const matching = await Workout.find({ focus }).lean();
  if (matching.length > 0) {
    return matching.map((workout) => ({
      ...workout,
      reason: recentActivity
        ? `Based on your recent ${recentActivity.type} activity`
        : `Based on your ${focus} fitness goal`,
    }));
  }

  const fallback = await Workout.find().lean();
  return fallback.map((workout) => ({
    ...workout,
    reason: `Suggested for your ${focus} fitness goal`,
  }));
}

export { User };
