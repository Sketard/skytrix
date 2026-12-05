package com.skytrix.model.entity;

import java.time.Instant;

import com.skytrix.model.enums.RoomMode;
import com.skytrix.model.enums.RoomStatus;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Entity
@NoArgsConstructor
@AllArgsConstructor
@Getter
@Setter
public class Room {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(unique = true, nullable = false, length = 6)
    private String roomCode;

    @ManyToOne
    private User player1;

    @ManyToOne
    private User player2;

    @Column(name = "player1_decklist_id")
    private Long player1DecklistId;

    @Column(name = "player2_decklist_id")
    private Long player2DecklistId;

    @Enumerated(EnumType.STRING)
    private RoomStatus status;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private RoomMode mode = RoomMode.STANDARD;

    // --- BOOSTER mode only ---
    private String boosterSetName;
    private Integer boosterCount;
    private Integer minMainDeckSize;
    /** Turn time of the duel in seconds; null = duel-server default. */
    private Integer turnTimeSecs;
    /** The player has submitted a deck built from their pulls. */
    @Column(name = "player1_ready", nullable = false)
    private boolean player1Ready;
    @Column(name = "player2_ready", nullable = false)
    private boolean player2Ready;

    private String duelServerId;
    private String wsToken1;
    private String wsToken2;
    private Instant createdAt;
    private Instant updatedAt;

    @PrePersist
    protected void onCreate() {
        createdAt = Instant.now();
        updatedAt = Instant.now();
    }

    public boolean isBooster() {
        return mode == RoomMode.BOOSTER;
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = Instant.now();
    }
}
