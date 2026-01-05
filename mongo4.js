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
        // Add these indexes
        await db.collection('rooms').createIndex({ 'participants': 1 });
        await db.collection('rooms').createIndex({ 'isGroup': 1, 'isActive': 1 });


        return db;
    } catch (error) {
        console.error('❌ MongoDB connection error:', error);
        throw error;
    }
}

// Add function to get user's groups
export async function getUserGroups(userId) {
    const db = await connectToDatabase();
    return await db.collection('rooms')
        .find({ 
            participants: new ObjectId(userId),
            isGroup: true,
            isActive: true
        })
        .project({ participants: 1, displayName: 1, admin: 1, createdAt: 1 })
        .toArray();
}
// FIXED: createRoom (proper insert)
// export async function createRoom(roomData) {
//     const database = await connectToDatabase();
//     const result = await database.collection('rooms').insertOne(roomData);
//     return { insertedId: result.insertedId, ...roomData };
// }
// Enhanced createRoom function
export async function createRoom(roomData) {
    const db = await connectToDatabase();
    
    // Validate participants are ObjectIds
    if (roomData.participants) {
        roomData.participants = roomData.participants.map(pid => 
            pid instanceof ObjectId ? pid : new ObjectId(pid)
        );
    }
    
    const result = await db.collection('rooms').insertOne(roomData);
    
    // Also add room to each participant's profile
    await Promise.all(
        roomData.participants.map(async (participantId) => {
            await db.collection('users').updateOne(
                { _id: participantId },
                { $addToSet: { rooms: roomData.name } }
            );
        })
    );
    
    return { ...roomData, _id: result.insertedId };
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

// export async function updateUserOnlineStatus(userId, socketId, isOnline, room = null) {
//     const database = await connectToDatabase();
//     const updateData = { isOnline, socketId, lastSeen: new Date() };
//     if (room !== undefined) updateData.room = room;

//     await database.collection('users').updateOne(
//         { email: userId }, // Assuming userId passed is the email or unique ID
//         { $set: updateData }
//     );
// }

// FIXED: Use _id for userId (Mongo ObjectId)
// export async function updateUserOnlineStatus(userId, socketId, isOnline, room = null) {
//     const database = await connectToDatabase();
//     const updateData = { isOnline, socketId, lastSeen: new Date() };
//     if (room !== undefined) updateData.room = room;
//     await database.collection('users').updateOne(
//         { _id: new ObjectId(userId) },  // FIXED: _id match
//         { $set: updateData }
//     );
// }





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


// FIXED: getAllActiveRooms (use rooms collection)
// export async function getAllActiveRooms() {
//     const database = await connectToDatabase();
//     const rooms = await database.collection('rooms').find({ isActive: true }).toArray();
//     return rooms.map(room => ({
//         name: room.name,
//         userCount: room.userCount || 0,
//         createdAt: room.createdAt
//     }));
// }









export async function removeUserBySocketId(socketId) {
    const database = await connectToDatabase();
    await database.collection('users').updateOne(
        { socketId },
        { $set: { isOnline: false, socketId: null, room: null } }
    );
}


/* --- Room & Message Operations --- */

// export async function saveMessage(message) {
//     const database = await connectToDatabase();
//     return await database.collection('messages').insertOne({
//         ...message,
//         timestamp: new Date()
//     });
// }
// ---------------------------------------------------------------
// export async function saveMessage(data) {
//     const db = await connectToDatabase();
    
//     const messageDocument = {
//         room: data.room, // "Project-X" OR "user1ID_user2ID"
//         senderId: new ObjectId(data.userId),
//         username: data.username,
//         text: data.text,
//         timestamp: new Date(),
//         isPrivate: data.room.includes('_') // Simple check: DMs contain underscores
//     };

//     // If it's private, we might want to explicitly store the recipientId
//     if (messageDocument.isPrivate) {
//         // Extract the other ID from the room name
//         const ids = data.room.split('_');
//         const recipientId = ids.find(id => id !== data.userId);
//         messageDocument.recipientId = new ObjectId(recipientId);
//     }

//     return await db.collection('messages').insertOne(messageDocument);
// }
// -----------------------------------------------------------------


//     export async function saveMessage(data) {
//     const db = await connectToDatabase();
    
//     // Ensure room and userId exist
//     // if (!data.room || !data.userId) {
//     //     throw new Error("Missing room or userId in message data");
//     // }

//     if (!data.room) {
//         throw new Error("Missing room in message data");
//     }
//      if (!data.userId) {
//         throw new Error("Missing userId in message data");
//     }

//     const messageDocument = {
//         room: data.room,
//         senderId: new ObjectId(data.userId) ,
//         username: data.username,
//         text: data.text,
//         timestamp: new Date(),
//         isPrivate: data.room.includes('_')
//     };

//     if (messageDocument.isPrivate) {
//         const ids = data.room.split('_');
        
//         // Convert data.userId to string to ensure the comparison works
//         const currentUserIdStr = data.userId.toString();
        
//         const recipientIdStr = ids.find(id => id !== currentUserIdStr);

//         // CRITICAL: Check if recipientIdStr actually exists and is valid
//         if (!recipientIdStr || recipientIdStr.length !== 24) {
//             console.error("Invalid recipient ID extracted from room:", data.room);
//             throw new Error(`Invalid recipient ID: ${recipientIdStr}`);
//         }

//         messageDocument.recipientId = new ObjectId(recipientIdStr);
//     }

//     const result = await db.collection('messages').insertOne(messageDocument);
    
//     // Return the full document so the server can use the recipientId and _id
//     return { ...messageDocument, _id: result.insertedId };
// }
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

// export async function getUsersInRoom(room) {
//     const database = await connectToDatabase();
//     return await database.collection('users')
//         .find({ room, isOnline: true })
//         .project({ password: 0 })
//         .toArray();
// }



// export async function getAllActiveRooms() {
//     const database = await connectToDatabase();
//     const rooms = await database.collection('users').distinct('room', { room: { $ne: null } });
    
//     return await Promise.all(rooms.map(async (roomName) => {
//         const userCount = await database.collection('users').countDocuments({ room: roomName, isOnline: true });
//         return { name: roomName, userCount };
//     }));
// }






// export async function createRoom(roomName) {
//     const database = await connectToDatabase();
//     try {
//         await database.collection('rooms').updateOne(
//             { name: roomName },
//             { $setOnInsert: { name: roomName, created: new Date() } },
//             { upsert: true }
//         );
//         return true;
//     } catch (error) {
//         return false;
//     }
// }






// ADD: getOnlineUsers (for frontend list)
export async function getOnlineUsers() {
    const database = await connectToDatabase();
    return await database.collection('users')
        .find({ isOnline: true })
        .project({ password: 0, email: 0 })
        .toArray();
}

