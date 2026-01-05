import { MongoClient } from 'mongodb';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { ObjectId } from 'mongodb';

dotenv.config();

const DB_NAME = process.env.DB_NAME || 'chat_app';
// const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const MONGODB_URI = process.env.MONGODB_URI;
let client = null;
let db = null;

export async function connectToDatabase() {
    if (db) return db;
    try {
        if (!client) {
            client = new MongoClient(MONGODB_URI);
        }
        await client.connect();
        db = client.db(DB_NAME);
        
        console.log('✅ Connected to MongoDB');

        // Initialize Indexes
        await db.collection('messages').createIndex({ room: 1, timestamp: -1 });
        await db.collection('rooms').createIndex({ name: 1 }, { unique: true });
        await db.collection('users').createIndex({ socketId: 1 });
        await db.collection('users').createIndex({ email: 1 }, { unique: true });

        return db;
    } catch (error) {
        console.error('❌ MongoDB connection error:', error);
        throw error;
    }
}

/* --- User Operations --- */


export async function createUser(userData) {
    const database = await connectToDatabase();
    return await database.collection('users').insertOne(userData);
}
export async function getUserById(userId) {
    const database = await connectToDatabase();
    return await database.collection('users').findOne({ _id: new ObjectId(userId)  });
}
export async function getUserByEmail(email) {
    const database = await connectToDatabase();
    return await database.collection('users').findOne({ email });
}

export async function login(email, password) {
    const database = await connectToDatabase();
    const user = await database.collection('users').findOne({ email });
    if (user && await bcrypt.compare(password, user.password)) {
        const { password, ...userWithoutPassword } = user;
        return userWithoutPassword;
    }
    return false;
}
// mongoDemo.js updates
export async function updateUserOnlineStatus(userId, socketId, isOnline, room = null) {
    if (!ObjectId.isValid(userId)) return; // Safety check
    const database = await connectToDatabase();
    const updateData = { isOnline, socketId, lastSeen: new Date() };
    if (room !== null) updateData.room = room;

    await database.collection('users').updateOne(
        { _id: new ObjectId(userId) },
        { $set: updateData }
    );
}

// Ensure getAllActiveRooms includes the isGroup flag for the frontend
export async function getAllActiveRooms() {
    const database = await connectToDatabase();
    const rooms = await database.collection('rooms').find({ isActive: true }).toArray();
    return rooms.map(room => ({
        id: room._id,
        name: room.name,
        isGroup: room.isGroup !== false, // default to true if not specified
        userCount: room.userCount || 0,
        createdAt: room.createdAt
    }));
}



export async function removeUserBySocketId(socketId) {
    const database = await connectToDatabase();
    await database.collection('users').updateOne(
        { socketId },
        { $set: { isOnline: false, socketId: null, room: null } }
    );
}


export async function saveMessage(data) {
    const db = await connectToDatabase();
    
    const messageDocument = {
        room: data.room,
        senderId: new ObjectId(data.senderId), // Use senderId
        username: data.username,
        text: data.text,
        timestamp: new Date(),
        isPrivate: data.isPrivate || data.room.includes('_')
    };
    
    // FIX: Use explicit recipientId if provided
    if (data.recipientId) {
        messageDocument.recipientId = new ObjectId(data.recipientId);
    } else if (messageDocument.isPrivate) {
        // Fallback to extraction only if recipientId not provided
        const ids = data.room.split('_');
        const currentUserIdStr = data.senderId.toString();
        const recipientIdStr = ids[0] === currentUserIdStr ? ids[1] : ids[0];
        
        if (ObjectId.isValid(recipientIdStr)) {
            messageDocument.recipientId = new ObjectId(recipientIdStr);
        }
    }
    
    const result = await db.collection('messages').insertOne(messageDocument);
    return { ...messageDocument, _id: result.insertedId };
}

// Example helper for getting messages
export async function getMessages(roomName) {
    const db = await connectToDatabase();
    return await db.collection('messages')
        .find({ room: roomName })
        .sort({ timestamp: 1 }) // Oldest first
        .limit(50)             // Limit to last 50 messages
        .toArray();
}



export async function getRoomByRoomId(roomId) {
    const db = await connectToDatabase();
    return await db.collection('rooms').findOne({ 
            _id: new ObjectId(roomId) 
        });
    }

// ADD: getRoomByName
export async function getRoomByName(roomName) {
    const database = await connectToDatabase();
    return await database.collection('rooms').findOne({ name: roomName });
}
// Example helper for getting online users
export async function getUsersInRoom() {
    const db = await connectToDatabase();
    return await db.collection('users')
        .find({ isOnline: true })
        .project({ password: 0 }) // Don't send passwords!
        .toArray();
}


// FIXED: createRoom (proper insert)
export async function createRoom(roomData) {
    const database = await connectToDatabase();
    const result = await database.collection('rooms').insertOne(roomData);
    return { insertedId: result.insertedId, ...roomData };
}

// ADD: getOnlineUsers (for frontend list)
export async function getOnlineUsers() {
    const database = await connectToDatabase();
    return await database.collection('users')
        .find({ isOnline: true })
        .project({ password: 0, email: 0 })
        .toArray();
}

// Store refresh token
export const storeRefreshToken = async (tokenData) => {
    const db = await connectToDatabase();
    await db.collection('refreshTokens').insertOne(tokenData);
};

// Get refresh token
export const getRefreshToken = async (refreshToken) => {
    const db = await connectToDatabase();
    return await db.collection('refreshTokens').findOne({ refreshToken });
};

// Delete refresh token
export const deleteRefreshToken = async (refreshToken) => {
    const db = await connectToDatabase();
    await db.collection('refreshTokens').deleteOne({ refreshToken });
};
