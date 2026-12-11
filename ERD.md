```mermaid
erDiagram
    USERS ||--o{ PETS : "lists / owns"
    USERS ||--o{ FAVORITES : "saves"
    PETS ||--o{ FAVORITES : "is favorited in"
    USERS ||--o{ ADOPTION_REQUESTS : "submits (adopter)"
    USERS ||--o{ ADOPTION_REQUESTS : "receives (owner)"
    PETS ||--o{ ADOPTION_REQUESTS : "is requested for"
    USERS ||--o{ CONVERSATIONS : "participates as user_1"
    USERS ||--o{ CONVERSATIONS : "participates as user_2"
    PETS ||--o{ CONVERSATIONS : "discussed in"
    CONVERSATIONS ||--o{ MESSAGES : "contains"
    USERS ||--o{ MESSAGES : "sends"
    USERS ||--o{ NOTIFICATIONS : "receives"
    USERS ||--o{ REPORTS : "submits (reporter)"
    PETS ||--o{ REPORTS : "is reported in"
    USERS ||--o{ REPORTS : "is reported in"

    USERS {
        uuid id PK
        text firebase_uid UK "Firebase Auth UID"
        text email UK
        text full_name
        text avatar_url
        text phone
        text address
        text bio
        text role "user | admin"
        text status "active | suspended | banned"
        timestamptz created_at
        timestamptz updated_at
    }

    PETS {
        uuid id PK
        uuid owner_id FK "References USERS.id"
        text name
        text species "dog | cat | bird | rabbit | other"
        text breed
        text age
        text gender "male | female"
        text size "small | medium | large"
        text description
        text location
        text[] image_urls
        boolean is_vaccinated
        boolean is_neutered
        boolean is_verified "Verified via verify-pet-photo edge function"
        text status "pending | available | adopted | rejected"
        timestamptz created_at
        timestamptz updated_at
    }

    FAVORITES {
        uuid id PK
        uuid user_id FK "References USERS.id"
        uuid pet_id FK "References PETS.id"
        timestamptz created_at
    }

    ADOPTION_REQUESTS {
        uuid id PK
        uuid pet_id FK "References PETS.id"
        uuid adopter_id FK "References USERS.id"
        uuid owner_id FK "References USERS.id"
        text message
        text living_situation
        boolean has_other_pets
        text experience
        text status "pending | approved | rejected | cancelled"
        timestamptz created_at
        timestamptz updated_at
    }

    CONVERSATIONS {
        uuid id PK
        uuid participant_1_id FK "References USERS.id"
        uuid participant_2_id FK "References USERS.id"
        uuid pet_id FK "References PETS.id (nullable)"
        text last_message
        timestamptz last_message_at
        timestamptz created_at
    }

    MESSAGES {
        uuid id PK
        uuid conversation_id FK "References CONVERSATIONS.id"
        uuid sender_id FK "References USERS.id"
        text content
        text image_url "Nullable attachment"
        boolean is_read
        timestamptz created_at
    }

    NOTIFICATIONS {
        uuid id PK
        uuid user_id FK "References USERS.id"
        text type "adoption_update | new_message | listing_status | system"
        text title
        text body
        jsonb metadata "Target route & entity IDs"
        boolean is_read
        timestamptz created_at
    }

    REPORTS {
        uuid id PK
        uuid reporter_id FK "References USERS.id"
        uuid reported_pet_id FK "References PETS.id (nullable)"
        uuid reported_user_id FK "References USERS.id (nullable)"
        text reason
        text details
        text status "pending | reviewed | resolved | dismissed"
        text admin_notes
        timestamptz created_at
        timestamptz updated_at
    }
