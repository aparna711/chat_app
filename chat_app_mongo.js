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

export async function getAllActiveRooms(){
      const database = await connectToDatabase();
      return await database.collection('rooms').distinct('name');
}
export async function createUser(userData) {
    const database = await connectToDatabase();
    return await database.collection('users').insertOne(userData);
}
export async function getAllUsers() {
    const database = await connectToDatabase();
    return  await database.collection('users')
            .find({})
            .project({ password: 0, socketId: 0 })
            .toArray();
}

// Add this function to chat_app_mongo.js
// export async function getAllUsers() {
//     const database = await connectToDatabase();
//     return await database.collection('users')
//         .find({})
//         .project({ 
//             _id: 1,
//             username: 1,
//             email: 1,
//             isOnline: 1,
//             lastSeen: 1,
//             createdAt: 1
//         })
//         .toArray();
// }


// export async function getAllUsers() {
//     const database = await connectToDatabase();
//     return  await database.collection('users').find({}, {
//             projection: {
//                 _id: 1,
//                 username: 1,
//                 email: 1,
//                 isOnline: 1,
//                 lastSeen: 1,
//                 socketId: 1
//             }
//         }).toArray();
// }



// Add to chat_app_mongo.js
// export async function getAllUsers() {
//     try {
//         const database = await connectToDatabase();
//         const users = await database.collection('users').find({}, {
//             projection: {
//                 password: 0, // Exclude password
//                 refreshTokens: 0 // Exclude sensitive data
//             }
//         }).toArray();
        
//         return users.map(user => ({
//             ...user,
//             _id: user._id.toString()
//         }));
//     } catch (error) {
//         console.error('Error getting all users:', error);
//         throw error;
//     }
// }

 
export async function getUserById(userId) {
    const database = await connectToDatabase();
    return await database.collection('users').findOne({ _id: new ObjectId(userId)  });
}
export async function getUserByEmail(email) {
    const database = await connectToDatabase();
    return await database.collection('users').findOne({ email });
}
// Add these functions to your MongoDB operations
//=======================================================
export async function getPrivateRoom(roomName) {
    const database = await connectToDatabase();
    return await database.collection('rooms').findOne({ 
        name: roomName,
        isGroup: false 
    });
}

export async function roomExists(roomName) {
    const database = await connectToDatabase();
    const room = await database.collection('rooms').findOne({ name: roomName });
    return !!room;
}

export async function updateRoomParticipants(roomName, userId) {
    const database = await connectToDatabase();
    await database.collection('rooms').updateOne(
        { name: roomName },
        { 
            $addToSet: { participants: userId },
            $inc: { userCount: 1 },
            $set: { lastActivity: new Date() }
        },
        { upsert: true }
    );
}
//==================================================================================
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
    console.log("User log :", userId);
    const database = await connectToDatabase();
    const updateData = { isOnline, socketId, lastSeen: new Date() };
    if (room !== null) updateData.room = room;
    await database.collection('users').updateOne(
        { _id: new ObjectId(userId) },
        { $set: updateData }
    );
}


// Update getAllActiveRooms to include admin info
export async function getAllActiveRooms() {
    const database = await connectToDatabase();
    const rooms = await database.collection('rooms').find({ isActive: true }).toArray();
    return rooms.map(room => ({
        id: room._id,
        name: room.name,
        isGroup: room.isGroup || false,
        createdBy: room.createdBy,
        admins: room.admins || [],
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
    
    try {
        console.log('💾 MONGO: saveMessage called with:', {
            room: data.room,
            senderId: data.senderId,
            text: data.text?.substring(0, 50) + '...',
            username: data.username
        });
        
        // ✅ SAFELY CONVERT senderId TO ObjectId
        let senderIdObject;
        try {
            // Check if it's already an ObjectId instance
            if (data.senderId instanceof ObjectId) {
                senderIdObject = data.senderId;
            } 
            // Check if it's a valid ObjectId string
            else if (data.senderId && ObjectId.isValid(data.senderId)) {
                senderIdObject = new ObjectId(data.senderId);
            } else {
                console.error('❌ Invalid senderId format:', data.senderId);
                throw new Error('Invalid senderId format: ' + data.senderId);
            }
        } catch (error) {
            console.error('❌ senderId conversion error:', error);
            throw error;
        }
        
        const isPrivate = data.room.includes('_') || data.isPrivate;
        
        const messageDocument = {
            room: data.room,
            senderId: senderIdObject,
            username: data.username || 'Unknown',
            text: data.text || '',
            timestamp: new Date(),
            isPrivate: isPrivate
        };
        
        // ✅ Extract recipient ID for private messages
        if (isPrivate && data.room.includes('_')) {
            const ids = data.room.split('_');
            const currentUserId = senderIdObject.toString();
            const recipientId = ids.find(id => id !== currentUserId);
            
            if (recipientId && ObjectId.isValid(recipientId)) {
                messageDocument.recipientId = new ObjectId(recipientId);
                console.log('💾 MONGO: Private message to recipient:', recipientId);
            }
        }
        
        console.log('💾 MONGO: Inserting document:', {
            room: messageDocument.room,
            senderId: messageDocument.senderId.toString(),
            textLength: messageDocument.text.length,
            isPrivate: messageDocument.isPrivate
        });
        
        const result = await db.collection('messages').insertOne(messageDocument);
        
        const savedMessage = {
            _id: result.insertedId,
            senderId: messageDocument.senderId,
            username: messageDocument.username,
            text: messageDocument.text,
            timestamp: messageDocument.timestamp,
            room: messageDocument.room,
            isPrivate: messageDocument.isPrivate,
            recipientId: messageDocument.recipientId
        };
        
        console.log('✅ MONGO: Message saved successfully. ID:', savedMessage._id.toString());
        return savedMessage;
        
    } catch (error) {
        console.error('❌ MONGO: Error saving message:', error);
        console.error('❌ MONGO: Error stack:', error.stack);
        throw error;
    }
}
export async function getMessages(roomName) {
    const db = await connectToDatabase();
    console.log(`📂 MONGO: Fetching messages for room: "${roomName}"`);

    try {
        // Direct, exact match query
        const messages = await db.collection('messages')
            .find({ room: roomName }) // Simple exact match
            .sort({ timestamp: 1 })
            .limit(100)
            .toArray();

        console.log(`📂 MONGO: Found ${messages.length} messages.`);
        return messages;

    } catch (error) {
        console.error('❌ MONGO Error:', error);
        throw error;
    }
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

